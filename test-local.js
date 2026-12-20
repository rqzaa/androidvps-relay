const net=require('node:net');
const echo=net.createServer(s=>s.pipe(s)); echo.listen(18099,'127.0.0.1');
async function main(){
  const h=await (await fetch('http://127.0.0.1:10001/health')).json();
  console.log('health',JSON.stringify(h));
  const t=await (await fetch('http://127.0.0.1:10001/test?host=region1.v2.argotunnel.com&port=7844')).json();
  console.log('test-region1',JSON.stringify(t));
  const bad=await fetch('http://127.0.0.1:10001/test?host=example.com&port=443');
  console.log('test-allowlist-status',bad.status);
  // auth ditolak: token salah
  await new Promise(r=>{const ws=new WebSocket('ws://127.0.0.1:10001/relay/salah?host=127.0.0.1&port=18099');
    ws.onopen=()=>{console.log('auth-salah DITERIMA (gagal)');r()}; ws.onerror=()=>{console.log('auth-salah ditolak ok');r()}; ws.onclose=()=>r(); setTimeout(r,3000);});
  // echo lewat relay token benar
  await new Promise(r=>{const ws=new WebSocket('ws://127.0.0.1:10001/relay/dummytes?host=127.0.0.1&port=18099');
    ws.binaryType='arraybuffer';
    ws.onopen=()=>ws.send(Buffer.from('halo-relay-hp'));
    ws.onmessage=e=>{console.log('echo',Buffer.from(e.data).toString());ws.close();r()};
    ws.onerror=()=>{console.log('echo error');r()}; setTimeout(()=>{console.log('echo timeout');r()},5000);});
  echo.close(); process.exit(0);
}
main();
