import { request as httpRequest } from 'node:http';
import { isAbsolute } from 'node:path';

// A dedicated filesystem-mounted socket keeps model traffic off public ports.
// The caller supplies the fixed server configuration, never a request parameter.
export function unixModelFetch(socketPath:string, path:'/v1/chat/completions'|'/v1/embeddings'):typeof fetch {
  if(!isAbsolute(socketPath)||socketPath.includes('\0')||!socketPath.endsWith('.sock'))throw Error('INVALID_MODEL_SOCKET');
  return async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    if(url.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!==path||
      url.username||url.password||url.search||url.hash||init?.method!=='POST'||
      typeof init.body!=='string'||Buffer.byteLength(init.body)>160000)throw Error('INVALID_SOCKET_REQUEST');
    const body=init.body,signal=init.signal;
    if(signal?.aborted)throw Error('MODEL_SOCKET_ABORTED');
    return new Promise<Response>((resolve,reject)=>{
      const req=httpRequest({socketPath,path,method:'POST',agent:false,
        headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},signal:signal??undefined},res=>{
        const parts:Buffer[]=[];let size=0;
        res.on('data',(chunk:Buffer)=>{
          size+=chunk.length;
          if(size>512000){req.destroy(Error('MODEL_SOCKET_RESPONSE_LIMIT'));res.destroy();return;}
          parts.push(chunk);
        });
        res.on('error',reject);
        res.on('aborted',()=>reject(Error('MODEL_SOCKET_ABORTED')));
        res.on('end',()=>{
          const status=res.statusCode??503;
          if(status>=300&&status<400){reject(Error('MODEL_SOCKET_REDIRECT'));return;}
          try{resolve(new Response(Buffer.concat(parts).toString('utf8'),{status,headers:{'Content-Type':'application/json'}}));}
          catch(error){reject(error);}
        });
      });
      req.on('error',reject);
      req.setTimeout(90000,()=>req.destroy(Error('MODEL_SOCKET_TIMEOUT')));
      req.end(body);
    });
  };
}
export function configuredModelFetch(model:'a10'|'memory'|'e5'):typeof fetch {
  if(process.env.ECHO_MODEL_TRANSPORT!=='unix')return fetch;
  return unixModelFetch('/run/echo-frank/'+model+'.sock',model==='e5'?'/v1/embeddings':'/v1/chat/completions');
}
