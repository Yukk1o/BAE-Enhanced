//! A typed WGSL expression per output. User names are resolved to graph values,
//! never pasted into the shader. Both compiler targets use the same lowering.
use crate::{Operation, Type, expression};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(untagged)]
pub enum PortValue {
    Float(f32),
    Vec2([f32; 2]),
    Vec3([f32; 3]),
    Color([f32; 4]),
}

#[derive(Default, Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum WgslControl {
    #[default]
    Slider,
    Angle,
    Checkbox,
    Popup,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct WgslInput {
    pub key: String,
    #[serde(rename = "type")]
    pub ty: Type,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub control: Option<WgslControl>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub choices: Option<Vec<String>>,
    pub default: Option<PortValue>,
    pub range: Option<[f32; 2]>,
    pub name: Option<String>,
    pub english_name: Option<String>,
    pub id: Option<u32>,
    pub expose: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct WgslOutput {
    pub key: String,
    #[serde(rename = "type")]
    pub ty: Type,
    pub expression: String,
}

fn width(ty: Type) -> Result<usize, String> {
    match ty {
        Type::Float => Ok(1),
        Type::Vec2 => Ok(2),
        Type::Vec3 => Ok(3),
        Type::Color => Ok(4),
        Type::Mat4 => Ok(expression::MAT4),
        Type::Image => Err("WGSL expects sampled color, not an image handle".into()),
        Type::Field | Type::Instances | Type::Shape => {
            Err("Field, Shape and Instances require native nodes".into())
        }
    }
}
pub(super) fn valid_key(key: &str) -> bool {
    key.len() <= 48
        && key.starts_with(|c: char| c.is_ascii_alphabetic())
        && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !matches!(key, "uv" | "time")
}

fn keys<'a>(keys: impl Iterator<Item = &'a str>) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for k in keys {
        if !valid_key(k) || !seen.insert(k) {
            return Err(format!("invalid, reserved or duplicate WGSL port '{k}'"));
        }
    }
    Ok(())
}
impl WgslInput {
    pub(crate) fn constant(&self) -> Option<Operation> {
        Some(match *self.default.as_ref()? {
            PortValue::Float(value) => Operation::Float { value },
            PortValue::Vec2(value) => Operation::Vec2 { value },
            PortValue::Vec3(value) => Operation::Vec3 { value },
            PortValue::Color(value) => Operation::Color { value },
        })
    }
    pub(crate) fn public(&self) -> bool {
        self.default.is_some() && self.expose.unwrap_or(true)
    }
    // Stable FNV-1a over two delimited keys. Keep a separate high ID range
    // for auto controls. Detect collisions instead of renumbering animations.
    pub(crate) fn disk_id(&self, node: &str) -> u32 {
        self.id.unwrap_or_else(|| {
            let hash = node
                .bytes()
                .chain([0])
                .chain(self.key.bytes())
                .fold(2166136261u32, |h, b| {
                    (h ^ u32::from(b)).wrapping_mul(16777619)
                });
            0x4000_0000 | (hash & 0x3fff_ffff)
        })
    }
    pub fn limits(&self, value: f32) -> [f32; 2] {
        self.range.unwrap_or_else(|| {
            let extent = (value.abs() * 2.).max(1.);
            [-extent, extent]
        })
    }
    fn check(&self) -> Result<(), String> {
        width(self.ty)?;
        if self.ty == Type::Mat4
            && (self.default.is_some() || self.expose == Some(true) || self.id.is_some())
        {
            return Err(format!(
                "WGSL mat4 input '{}' must be connected and cannot be exposed",
                self.key
            ));
        }
        let invalid = || {
            format!(
                "invalid WGSL default, range or control metadata for '{}'",
                self.key
            )
        };
        if self.id.is_some_and(|v| v == 0 || v > i32::MAX as u32)
            || self.control.is_some() && self.ty != Type::Float
            || self.range.is_some()
                && (self.ty != Type::Float
                    || self.control.unwrap_or_default() != WgslControl::Slider)
            || self.choices.is_some() && self.control != Some(WgslControl::Popup)
            || [&self.name, &self.english_name]
                .into_iter()
                .flatten()
                .any(|s| s.trim().is_empty() || s.chars().any(char::is_control))
        {
            return Err(invalid());
        }
        let Some(op) = self.constant() else {
            if self.expose == Some(true) || self.range.is_some() || self.control.is_some() {
                return Err(format!("WGSL input '{}' needs a default", self.key));
            }
            return Ok(());
        };
        let (v, ty) = op.constant().ok_or_else(invalid)?;
        if ty != self.ty
            || v.iter().any(|x| !x.is_finite() || x.abs() > 1e7)
            || ty == Type::Color && v.iter().any(|x| !(0.0..=1.).contains(x))
        {
            return Err(invalid());
        }
        match self.control.unwrap_or_default() {
            WgslControl::Checkbox if v[0] != 0. && v[0] != 1. => {
                return Err(format!("{}: checkbox default must be 0 or 1", self.key));
            }
            WgslControl::Popup => {
                let choices = self.choices.as_deref().unwrap_or_default();
                if choices.is_empty()
                    || choices
                        .iter()
                        .any(|s| s.trim().is_empty() || s.chars().any(char::is_control))
                    || v[0].fract() != 0.
                    || !(1..=choices.len()).contains(&(v[0] as usize))
                {
                    return Err(format!(
                        "{}: popup needs labels and a 1-based default",
                        self.key
                    ));
                }
            }
            _ => {}
        }
        if let Some([lo, hi]) = self.range
            && (!lo.is_finite() || !hi.is_finite() || lo >= hi || !(lo..=hi).contains(&v[0]))
        {
            return Err(invalid());
        }
        Ok(())
    }
}
impl Operation {
    pub(crate) fn terms(
        &self,
        values: Option<&[&str]>,
        clock: &'static str,
    ) -> Result<(Vec<String>, bool), String> {
        let Self::Wgsl {
            input,
            expression,
            inputs,
            outputs,
        } = self
        else {
            return Err("expected WGSL node".into());
        };
        if let Some(code) = expression {
            if !inputs.is_empty() || !outputs.is_empty() {
                return Err("use either expression or named WGSL outputs".into());
            }
            let color = [(
                "color",
                4,
                values.and_then(|v| v.first().copied()).unwrap_or("color"),
            )];
            let (code, timed) =
                expression::compile(code, if *input { &color } else { &[] }, clock, 4)?;
            return Ok((vec![code], timed));
        }
        if *input || inputs.len() > 32 || !(1..=16).contains(&outputs.len()) {
            return Err("WGSL requires 0–32 named inputs and 1–16 named outputs".into());
        }
        keys(inputs.iter().map(|p| p.key.as_str()))?;
        keys(outputs.iter().map(|p| p.key.as_str()))?;
        if values.is_some_and(|v| v.len() != inputs.len()) {
            return Err("missing WGSL binding".into());
        }
        let mut bindings = Vec::new();
        for (i, p) in inputs.iter().enumerate() {
            p.check()?;
            bindings.push((
                p.key.as_str(),
                width(p.ty)?,
                values.map_or(p.key.as_str(), |v| v[i]),
            ));
        }
        let mut codes = Vec::new();
        let mut timed = false;
        for out in outputs {
            let (code, uses_time) =
                expression::compile(&out.expression, &bindings, clock, width(out.ty)?)
                    .map_err(|e| format!("WGSL output '{}': {e}", out.key))?;
            codes.push(code);
            timed |= uses_time;
        }
        Ok((codes, timed))
    }
}
