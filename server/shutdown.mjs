// Stop accepting new work before tearing down dependencies. Allow writes to
// finish even if their client disconnects. Only abandon stalled read sockets.
export function gracefulServer(server,handle,cleanup,{readMs=3500,limitMs=9000,exit=code=>process.exit(code)}={}){
  let stopping=false;
  const writes=new Set(),sockets=new Set(),protectedSockets=new Map();
  server.on('connection',socket=>{
    sockets.add(socket);
    socket.once('close',()=>sockets.delete(socket));
  });
  server.on('request',(req,res)=>{
    if(stopping){
      res.writeHead(503,{'Connection':'close','Retry-After':'5'});
      res.end();
      return;
    }
    const socket=req.socket;
    const writing=!['GET','HEAD'].includes(req.method);
    const work=Promise.resolve().then(()=>handle(req,res)).catch(()=>{
      if(!res.headersSent)res.writeHead(500);
      res.end('Request failed.');
    });
    if(writing){
      writes.add(work);
      protectedSockets.set(socket,(protectedSockets.get(socket)||0)+1);
      work.finally(()=>{
        writes.delete(work);
        const remaining=protectedSockets.get(socket)-1;
        if(remaining)protectedSockets.set(socket,remaining);
        else protectedSockets.delete(socket);
      });
    }
    res.once('finish',()=>{if(stopping)server.closeIdleConnections();});
  });
  return function shutdown(){
    if(stopping)return;
    stopping=true;
    const deadline=setTimeout(()=>{console.error('Shutdown deadline exceeded');exit(1);},limitMs);
    const drain=setTimeout(()=>{
      for(const socket of sockets)if(!protectedSockets.has(socket))socket.destroy();
    },readMs);
    server.close(async()=>{
      clearTimeout(drain);
      try{
        await Promise.allSettled(writes);
        await cleanup();
        clearTimeout(deadline);
        exit(0);
      }catch{
        clearTimeout(deadline);
        console.error('Shutdown cleanup failed');
        exit(1);
      }
    });
  };
}
