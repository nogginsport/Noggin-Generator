'use strict';
const crypto=require('node:crypto');
const {assemble,render}=require('../lib/noggin-quote');
const TTL=900;
const keyFor=id=>'noggin:quote-file:'+id;
function authorized(incoming,configured) {
  if(typeof configured!=='string'||configured.length<24||typeof incoming!=='string') return false;
  const a=Buffer.from(incoming), b=Buffer.from('Bearer '+configured);
  return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
function handler({db,fetcher=fetch,env=process.env,random=()=>crypto.randomBytes(24).toString('hex')}) {
  return async (req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    if(req.method==='GET'){
      const id=typeof req.query?.id==='string'?req.query.id:'';
      if(!/^[a-f0-9]{48}$/.test(id))return res.status(404).end();
      try {
        const file=await db.get(keyFor(id)); if(!file?.pdf)return res.status(404).end();
        res.setHeader('Content-Type','application/pdf');
        res.setHeader('Content-Disposition','attachment; filename="Noggin-Quote.pdf"');
        return res.status(200).send(Buffer.from(file.pdf,'base64'));
      } catch {return res.status(503).end();}
    }
    if(req.method!=='POST')return res.status(405).end();
    if(!authorized(req.headers?.authorization,env.NOGGIN_QUOTE_PILOT_KEY))return res.status(401).end();
    let d,q;
    try {
      d=typeof req.body==='string'?JSON.parse(req.body):req.body;
      const staff=(env.NOGGIN_QUOTE_STAFF_EMAIL||'').trim().toLowerCase();
      if(!d||!staff||d.staffOnly!==true||String(d.recipient).toLowerCase()!==staff)
        return res.status(403).json({error:'Only the staff test mailbox is enabled.'});
      q=assemble(d);
      const approved=new Set((env.NOGGIN_APPROVED_ASSET_HOSTS||'').split(',').map(x=>x.trim()).filter(Boolean));
      if(![q.hero,q.sheet].every(u=>approved.has(new URL(u).hostname)))return res.status(422).json({error:'Design storage host has not been approved.'});
    } catch(e) {return res.status(422).json({error:e.message});}
    try {
      const origin=new URL(env.NOGGIN_QUOTE_ORIGIN);
      if(origin.protocol!=='https:'||origin.username||origin.password)throw new Error();
      // No redirects: a different host must never be read. Limit the streamed bytes.
      const response=await fetcher(q.hero,{redirect:'error',signal:AbortSignal.timeout(6500)});
      if(!response.ok||!/^image\/jpe?g(?:;|$)/i.test(response.headers.get('content-type')||''))return res.status(422).json({error:'Approved beanie image must be an available JPG.'});
      const chunks=[];let size=0;
      for await(const chunk of response.body){
        size+=chunk.length;
        if(size>2000000)return res.status(422).json({error:'Approved beanie image exceeds 2 MB.'});
        chunks.push(chunk);
      }
      let pdf;try {pdf=render(q,Buffer.concat(chunks));}catch(e){return res.status(422).json({error:e.message});}
      const id=random(); await db.set(keyFor(id),{pdf:pdf.toString('base64')},{ex:TTL});
      const url=new URL('/api/quote-preview',origin);url.searchParams.set('id',id);
      return res.status(200).json({pdfUrl:url.href,expiresInSeconds:TTL,revisionKey:q.revisionKey,body:'STAFF TEST ONLY\n\n'+q.body,totalPence:q.total,orderForm:q.orderForm});
    } catch {return res.status(503).json({error:'Could not create quote attachment. No draft was created by this endpoint.'});}
  };
}
module.exports=(req,res)=>handler({db:require('@vercel/kv').kv})(req,res);
module.exports.handler=handler;
