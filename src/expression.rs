//! Bounded, side-effect-free WGSL expression subset. Parse and type-check
//! before lowering. Only fixed built-ins and graph-owned bindings are emitted.
use std::fmt::Write;

/// Scalars and vectors use widths 1..=4. A matrix has its own operator rules.
pub(crate) const MAT4: usize = 16;

struct Term {
    code: String,
    width: usize,
}
struct Parser<'a> {
    rest: &'a str,
    bindings: &'a [(&'a str, usize, &'a str)],
    clock: &'static str,
    timed: bool,
    budget: usize,
}

type Result<T> = std::result::Result<T, &'static str>;

pub(crate) fn compile(
    source: &str,
    bindings: &[(&str, usize, &str)],
    clock: &'static str,
    expected: usize,
) -> std::result::Result<(String, bool), String> {
    if source.len() > 2048 || !source.is_ascii() {
        return Err("WGSL expects up to 2048 ASCII bytes".into());
    }
    let mut p = Parser {
        rest: source,
        bindings,
        clock,
        timed: false,
        budget: 128,
    };
    let diagnostic = |msg: &str, rest: &str| {
        let before = &source[..source.len() - rest.len()];
        let line = 1 + before.matches('\n').count();
        let column = 1 + before.rsplit('\n').next().unwrap_or_default().len();
        format!("{line}:{column}: {msg}")
    };
    let term = p.expr(0, 0).map_err(|e| diagnostic(e, p.rest))?;
    if !p.rest.trim().is_empty() {
        return Err(diagnostic(
            "expected a single WGSL expression without semicolon",
            p.rest.trim_start(),
        ));
    }
    if term.width != expected {
        return Err(diagnostic(
            match expected {
                1 => "WGSL output must be f32",
                2 => "WGSL output must be vec2f",
                3 => "WGSL output must be vec3f",
                MAT4 => "WGSL output must be mat4x4f",
                _ => "WGSL output must be vec4f",
            },
            source.trim_start(),
        ));
    }
    Ok((term.code, p.timed))
}

impl<'a> Parser<'a> {
    fn eat(&mut self, c: char) -> bool {
        self.rest = self.rest.trim_start();
        if let Some(tail) = self.rest.strip_prefix(c) {
            self.rest = tail;
            true
        } else {
            false
        }
    }
    fn take(&mut self, pred: impl Fn(u8) -> bool) -> &'a str {
        let n = self.rest.bytes().take_while(|b| pred(*b)).count();
        let (part, rest) = self.rest.split_at(n);
        self.rest = rest;
        part
    }
    fn expr(&mut self, depth: usize, precedence: u8) -> Result<Term> {
        if depth > 24 || self.budget == 0 {
            return Err("WGSL expression too complex");
        }
        self.budget -= 1;
        self.rest = self.rest.trim_start();
        let mut value = if self.eat('(') {
            let term = self.expr(depth + 1, 0)?;
            if !self.eat(')') {
                return Err("missing )");
            }
            term
        } else if self.eat('-') {
            let v = self.expr(depth + 1, 3)?;
            if v.width == MAT4 {
                return Err("cannot negate a matrix");
            }
            Term {
                width: v.width,
                code: format!("(-{})", v.code),
            }
        } else if self
            .rest
            .starts_with(|c: char| c.is_ascii_digit() || c == '.')
        {
            let before = self.rest;
            self.take(|b| b.is_ascii_digit());
            if let Some(rest) = self.rest.strip_prefix('.') {
                self.rest = rest;
                self.take(|b| b.is_ascii_digit());
            }
            if self.rest.starts_with(['e', 'E']) {
                self.rest = &self.rest[1..];
                if self.rest.starts_with(['+', '-']) {
                    self.rest = &self.rest[1..];
                }
                self.take(|b| b.is_ascii_digit());
            }
            let num = before[..before.len() - self.rest.len()]
                .parse::<f32>()
                .map_err(|_| "invalid WGSL number")?;
            if !num.is_finite() || num.abs() > 1e7 {
                return Err("WGSL number out of range");
            }
            if let Some(rest) = self.rest.strip_prefix('f') {
                self.rest = rest;
            }
            Term {
                width: 1,
                code: format!("{num:?}f"),
            }
        } else {
            let start = self.rest;
            let name = self.take(|b| b.is_ascii_alphanumeric() || b == b'_');
            match name {
                "uv" => Term {
                    width: 2,
                    code: "graph_uv".into(),
                },
                "time" => {
                    self.timed = true;
                    Term {
                        width: 1,
                        code: self.clock.into(),
                    }
                }
                _ if self.rest.trim_start().starts_with('(') => self.call(name, depth)?,
                _ => {
                    let &(_, width, code) = self
                        .bindings
                        .iter()
                        .find(|(key, _, _)| *key == name)
                        .ok_or_else(|| {
                        self.rest = start;
                        "unknown WGSL input or identifier"
                    })?;
                    Term {
                        width,
                        code: code.into(),
                    }
                }
            }
        };
        if value.width == MAT4 && self.eat('[') {
            self.rest = self.rest.trim_start();
            let column = self.take(|b| b.is_ascii_digit());
            if !matches!(column, "0" | "1" | "2" | "3") || !self.eat(']') {
                return Err("matrix column must be a constant 0..3");
            }
            write!(value.code, "[{column}]").unwrap();
            value.width = 4;
        }
        while self.eat('.') {
            let field = self.take(|b| b.is_ascii_alphabetic());
            if !(2..=4).contains(&value.width)
                || !(1..=4).contains(&field.len())
                || !["xyzw", "rgba"]
                    .iter()
                    .any(|set| field.chars().all(|c| set[..value.width].contains(c)))
            {
                return Err("invalid WGSL swizzle");
            }
            value.width = field.len();
            write!(value.code, ".{field}").unwrap();
        }
        loop {
            self.rest = self.rest.trim_start();
            let Some(op) = self.rest.chars().next() else {
                break;
            };
            let priority = match op {
                '+' | '-' => 1,
                '*' | '/' => 2,
                _ => break,
            };
            if priority <= precedence {
                break;
            }
            self.rest = &self.rest[1..];
            let rhs = self.expr(depth + 1, priority)?;
            if value.width == MAT4 || rhs.width == MAT4 {
                let width = match (value.width, op, rhs.width) {
                    (MAT4, '*', MAT4) => MAT4,
                    (MAT4, '*', 4) | (4, '*', MAT4) => 4,
                    _ => return Err("multiply a mat4x4f by a vec4f or another mat4x4f"),
                };
                value = Term {
                    width,
                    code: format!("({} * {})", value.code, rhs.code),
                };
                continue;
            }
            if value.width != rhs.width && value.width != 1 && rhs.width != 1 {
                return Err("WGSL vector sizes differ");
            }
            let width = value.width.max(rhs.width);
            let widen = |t: Term| {
                if t.width == width {
                    t.code
                } else {
                    format!("vec{width}f({})", t.code)
                }
            };
            value = Term {
                width,
                code: format!("({} {op} {})", widen(value), widen(rhs)),
            };
        }
        Ok(value)
    }
    fn call(&mut self, name: &str, depth: usize) -> Result<Term> {
        if !self.eat('(') {
            return Err("expected a WGSL function, number, uv, time or color");
        }
        let mut args = vec![self.expr(depth + 1, 0)?];
        while self.eat(',') {
            if args.len() >= 4 {
                return Err("too many arguments");
            }
            args.push(self.expr(depth + 1, 0)?);
        }
        if !self.eat(')') {
            return Err("missing ) after WGSL arguments");
        }
        let w = args[0].width;
        let same = args.iter().all(|v| v.width == w);
        let width = match (name, args.len()) {
            ("transpose", 1) if w == MAT4 => MAT4,
            ("mat4x4f", 4) if w == 4 && same => MAT4,
            _ if args.iter().any(|v| v.width == MAT4) => return Err("invalid matrix argument"),
            ("vec2f" | "vec3f" | "vec4f", _) => {
                let n = usize::from(name.as_bytes()[3] - b'0');
                if !(args.len() == 1 && w == 1) && args.iter().map(|t| t.width).sum::<usize>() != n
                {
                    return Err("wrong number of vector components");
                }
                n
            }
            (
                "sin" | "cos" | "abs" | "fract" | "floor" | "ceil" | "sqrt" | "saturate" | "exp"
                | "sign" | "round",
                1,
            ) => w,
            ("length", 1) if w > 1 => 1,
            ("normalize", 1) if w > 1 => w,
            ("dot" | "distance", 2) if same && w > 1 => 1,
            ("min" | "max" | "pow" | "step" | "atan2", 2) if same => w,
            ("mix", 3) if args[1].width == w && (same || args[2].width == 1) => w,
            ("clamp" | "smoothstep", 3) if same => w,
            _ => return Err("unsupported WGSL function or mismatched arguments"),
        };
        let values = args
            .into_iter()
            .map(|v| v.code)
            .collect::<Vec<_>>()
            .join(",");
        Ok(Term {
            width,
            code: format!("{name}({values})"),
        })
    }
}
