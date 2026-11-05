// Read-only production-shaped smoke test. Never sends email or creates an invoice.
const base=process.env.PILOT_SMOKE_BASE??'http://127.0.0.1:8788';
for(const [path,type] of [
  ['/api/health','json'],['/api/ready','json'],['/api/public-config','json'],['/','html']
]){
  const response=await fetch(base+path);
  if(!response.ok)throw new Error(path+' expected 2xx, got '+response.status);
  const body=await response.text();
  if(type==='html'&&!body.toLowerCase().includes('<html'))throw new Error('HTML entrypoint missing');
  if(type==='json')JSON.parse(body);
  console.log(path,'PASS',response.status);
}
