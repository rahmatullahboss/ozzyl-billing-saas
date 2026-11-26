// Tests use the loopback-only Mailpit mailbox and synthetic .invalid addresses.
const port = process.env.OZZYL_QA_MAILPIT_HTTP_PORT??'55493';
if(!/^[1-9][0-9]{1,4}$/.test(port)||Number(port)>65535)
  throw new Error('QA_MAILPIT_LOOPBACK_PORT_INVALID');
const base = 'http://127.0.0.1:'+port;
export async function mailLink(email:string,action:'verify'|'invite'|'reset'):Promise<string> {
  if(!email.endsWith('@example.invalid'))throw new Error('Mailpit lookup is only allowed for QA addresses');
  const prefix='#'+action+'=';
  for(let attempt=0;attempt<35;attempt++){
    const r=await fetch(base+'/api/v1/search?query='+encodeURIComponent('to:'+email));
    if(r.ok){
      const listing=await r.json() as {messages?:Array<{ID:string}>};
      for(const item of listing.messages??[]){
        const m=await fetch(base+'/api/v1/message/'+encodeURIComponent(item.ID));
        if(!m.ok)continue;
        const detail=await m.json() as {Text?:string;HTML?:string};
        const text=(detail.Text??'')+' '+(detail.HTML??'');
        const pos=text.indexOf(prefix);
        if(pos>=0){
          const fragment=text.slice(pos+prefix.length).match(/^[A-Za-z0-9_-]{43}/);
          if(fragment)return (process.env.APP_ORIGIN??'http://127.0.0.1:5175')+'/'+prefix+fragment[0];
        }
      }
    }
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw new Error('No '+action+' email reached local Mailpit for '+email);
}
