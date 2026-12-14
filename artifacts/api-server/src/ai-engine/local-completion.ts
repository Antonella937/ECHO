/** Server-owned local completion transport. No provider fallback or client URLs. */
export function localCompletion(options:{
  url:string|undefined; model:string|undefined; timeoutMs?:number; maxTokens?:number;
  json?:boolean; request?:typeof fetch;
}){
  if(!options.url||!options.model)throw Error('LOCAL_MODEL_NOT_CONFIGURED');
  const url=new URL(options.url);
  if(url.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url.hostname)||
      url.username||url.password||url.search||url.hash||url.pathname!=='/v1/chat/completions')
    throw Error('LOCAL_MODEL_ENDPOINT_REQUIRED');
  const model=options.model;
  const timeout=options.timeoutMs??90000;
  const maxTokens=options.maxTokens??512;
  if(!Number.isInteger(timeout)||timeout<1||timeout>180000||!Number.isInteger(maxTokens)||maxTokens<1||maxTokens>2048)
    throw Error('LOCAL_MODEL_INVALID_LIMITS');
  let busy=false;
  return async(input:{system:string;context:string}):Promise<string>=>{
    if(busy)throw Error('LOCAL_MODEL_BUSY');
    if(!input.system.trim()||input.system.length>16000||input.context.length>100000)throw Error('LOCAL_MODEL_INPUT_LIMIT');
    busy=true;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const request=options.request??fetch;
      const work=async()=>{
        const response=await request(url,{method:'POST',redirect:'error',signal:controller.signal,
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({model,stream:false,max_tokens:maxTokens,temperature:options.json?0:0.7,
            messages:[{role:'system',content:input.system},{role:'user',content:input.context}],
            ...(options.json?{response_format:{type:'json_object'}}:{})})});
        if(!response.ok)throw Error('LOCAL_MODEL_UNAVAILABLE');
        const value=await response.json() as {model?:string;choices?:Array<{message?:{content?:unknown};finish_reason?:string}>};
        if(value.model!==model)throw Error('LOCAL_MODEL_MISMATCH');
        const choice=value.choices?.[0];
        const text=choice?.message?.content;
        if(typeof text!=='string'||!text.trim()||text.length>20000||choice?.finish_reason==='length')
          throw Error('LOCAL_MODEL_INVALID_OUTPUT');
        return text.trim();
      };
      return await Promise.race([work(),new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>{controller.abort();reject(Error('LOCAL_MODEL_TIMEOUT'));},timeout);
      })]);
    }catch(error){
      if(error instanceof Error && /^LOCAL_MODEL_[A-Z_]+$/.test(error.message))throw error;
      throw Error('LOCAL_MODEL_UNAVAILABLE');
    }finally{if(timer!==undefined)clearTimeout(timer);busy=false;}
  };
}
