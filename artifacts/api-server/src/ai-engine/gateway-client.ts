import {request} from 'node:http';
import {isAbsolute} from 'node:path';

type Route = '/v1/status' | '/v1/jobs' | '/v1/jobs/get' | '/v1/jobs/cancel';
export function gatewayClient(socketPath='/run/echo-ai/gateway.sock'){
  if(!isAbsolute(socketPath)||!socketPath.endsWith('.sock')||socketPath.includes('\0'))throw Error('GATEWAY_INVALID_SOCKET');
  return async(path:Route,body?:Record<string,unknown>):Promise<{status:number;data:unknown}>=>{
    if(!['/v1/status','/v1/jobs','/v1/jobs/get','/v1/jobs/cancel'].includes(path)||
      (path==='/v1/status')!==(body===undefined))throw Error('GATEWAY_INVALID_REQUEST');
    const payload=body===undefined?'':JSON.stringify(body);
    if(Buffer.byteLength(payload)>162000)throw Error('GATEWAY_INPUT_LIMIT');
    return new Promise((resolve,reject)=>{
      const req=request({socketPath,path,method:body===undefined?'GET':'POST',agent:false,
        headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}},res=>{
        const status=res.statusCode??503;
        if(status>=300&&status<400){res.destroy();reject(Error('GATEWAY_REDIRECT'));return;}
        const chunks:Buffer[]=[];let bytes=0;
        res.on('data',(chunk:Buffer)=>{
          bytes+=chunk.length;
          if(bytes>2_200_000){req.destroy(Error('GATEWAY_OUTPUT_LIMIT'));res.destroy();return;}
          chunks.push(chunk);
        });
        res.on('error',reject);
        res.on('aborted',()=>reject(Error('GATEWAY_ABORTED')));
        res.on('end',()=>{
          try{resolve({status,data:JSON.parse(Buffer.concat(chunks).toString('utf8'))});}
          catch{reject(Error('GATEWAY_INVALID_JSON'));}
        });
      });
      const timer=setTimeout(()=>req.destroy(Error('GATEWAY_TIMEOUT')),8000);
      req.on('close',()=>clearTimeout(timer));
      req.on('error',reject);
      req.end(payload);
    });
  };
}
