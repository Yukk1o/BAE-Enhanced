// Explicit numeric conversion menus. These IDs are UI choices only.
// Reuse existing node kinds and exact output keys, including non-first ports.
export const channelFamilies = Object.freeze(['split','combine'].map(kind=>Object.freeze({
  id:kind,zh:kind==='split'?'拆分':'合并',en:kind==='split'?'Split':'Combine',
  choices:Object.freeze(['vec2','vec3','color'].map(type=>`${kind}_${type}`))
})));

export function conversionOptions(from,to='float',space) {
  const out=[];
  const wire=(a,b,c,d)=>({from:{node:a,port:b},to:{node:c,port:d}});
  function single(id,zh,en,key,input,output) {
    out.push({id,zh,en,from,to,nodes:[{id:'convert',key}],connections:[],
      input:{node:'convert',port:input},output:{node:'convert',port:output}});
  }
  if((from==='vec2'||from==='vec3')&&to==='float'){
    for(const axis of from==='vec2'?'xy':'xyz'){
      const a=axis.toUpperCase();
      single(axis,`取 ${a} 分量`,`${a} component`,`split_${from}`,'value',axis);
    }
    single('length','向量长度','Length',`math:length:${from}`,'value','value');
  }else if(from==='color'&&to==='float'){
    for(const [channel,zh,en] of [['r','红通道 R','Red'],['g','绿通道 G','Green'],['b','蓝通道 B','Blue'],['a','Alpha 通道 A','Alpha']])
      single(channel,zh,en,'split_color','color',channel);
    if(space==='srgb'){
      out.push({id:'luminance',zh:'相对亮度（不含透明度）',en:'Relative luminance (ignores alpha)',from,to,
        nodes:[{id:'linear',key:'color_math:srgb_decode'},{id:'rgb',key:'split_color'},
          {id:'channels',key:'combine_vec3'},{id:'weights',key:'vec3',value:[0.2126,0.7152,0.0722]},
          {id:'sum',key:'math:dot:vec3'}],
        connections:[wire('linear','color','rgb','color'),wire('rgb','r','channels','x'),
          wire('rgb','g','channels','y'),wire('rgb','b','channels','z'),
          wire('channels','value','sum','a'),wire('weights','value','sum','b')],
        input:{node:'linear',port:'color'},output:{node:'sum',port:'value'}});
    }
  }else if(from==='float'&&(to==='vec2'||to==='vec3')){
    single('repeat','各分量使用同一数值','Repeat on all axes','splat:'+to,'value','value');
  }else if(from==='float'&&to==='color'){
    out.push({id:'gray',zh:'灰度颜色（不透明）',en:'Opaque grayscale',from,to,
      nodes:[{id:'gray',key:'combine_color'},{id:'opaque',key:'float',value:1}],
      connections:[wire('opaque','value','gray','a')],
      inputs:['r','g','b'].map(port=>({node:'gray',port})),output:{node:'gray',port:'color'}});
  }
  return out;
}

// ID allocation and graph guards belong to the receiving editor. This function
// returns a detached patch. No implicit selection, save or history mutation.
export function planConversion(catalog,{from,to='float',space,choice,source,target,allocate,position=[0,0]}) {
  const recipe=conversionOptions(from,to,space).find(q=>q.id===choice);
  if(!recipe||typeof allocate!=='function')throw Error('Choose a compatible conversion');
  const used=new Set(), ids=new Map(), endpoints=[source,target].filter(Boolean);
  if(!source||endpoints.some(p=>typeof p.node!=='string'||!p.node||typeof p.port!=='string'||!p.port))throw Error('Missing endpoint');
  if((source.type!==undefined&&source.type!==from)||(target?.type!==undefined&&target.type!==to))throw Error('Endpoint type mismatch');
  if(target&&source.node===target.node)throw Error('Self connection');
  if(!Array.isArray(position)||position.length!==2||!position.every(Number.isFinite))throw Error('Invalid position');
  const reserved=new Set(endpoints.map(p=>p.node));
  const nodes=recipe.nodes.map((part,i)=>{
    const id=allocate(part.id);
    if(typeof id!=='string'||!new RegExp(catalog.document.limits.idPattern).test(id)||used.has(id)||reserved.has(id))
      throw Error('Invalid or reused ID');
    used.add(id); ids.set(part.id,id);
    const entry=catalog.nodes[part.key];
    if(!entry||entry.role!=='palette')throw Error('Missing creation key');
    const node=JSON.parse(JSON.stringify(entry.template));
    if(part.value!==undefined)node.operation.value=part.value;
    const aux=part.id==='weights'||part.id==='opaque';
    const col=part.id==='weights'?2:part.id==='sum'?3:part.id==='opaque'?0:part.id==='gray'?1:i;
    node.id=id;node.position=[position[0]+col*260,position[1]+(aux?235:0)];
    if(!node.position.every(n=>Number.isFinite(n)&&Math.abs(n)<=catalog.document.limits.finiteAbsMax))
      throw Error('Invalid position');
    return node;
  });
  const remap=p=>({node:ids.get(p.node),port:p.port});
  const copy=p=>({node:p.node,port:p.port});
  const connections=recipe.connections.map(c=>({from:remap(c.from),to:remap(c.to)}));
  for(const p of recipe.inputs??[recipe.input])connections.push({from:copy(source),to:remap(p)});
  const output=remap(recipe.output);
  if(target)connections.push({from:copy(output),to:copy(target)});
  return {nodes,connections,output};
}
