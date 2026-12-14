'use strict';
// Draft-only quote assembly. All client-facing artwork/pricing must be approved upstream.
const crypto = require('node:crypto');
const MONEY = new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'});
const money = n => MONEY.format(n/100);
const FORM='https://nogginsport.typeform.com/order';
function check(ok,message){if(!ok)throw new Error(message);}
function text(s,max=80){return typeof s==='string'?s.trim().replace(/[\r\n\t]+/g,' ').slice(0,max):'';}
function asset(s) {
  const u=new URL(s);
  check(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.endsWith('.public.blob.vercel-storage.com'),'Use the approved Noggin design URL.');
  return u.href;
}
function assemble(d) {
  const club=text(d.club), first=text(d.firstName,45)||'there';
  check(club&&club.toLowerCase()!=='none','Verified club name is missing.');
  check(/^\d{5,20}$/.test(String(d.mondayId))&&/^[\w-]{4,120}$/.test(d.approvedRevision||''),'An approved design revision and Monday item are required.');
  check(d.artworkApproved===true,'Artwork still needs approval.');
  const sheet=asset(d.sheetUrl);
  check(Array.isArray(d.lines)&&d.lines.length>0&&d.lines.length<=4,'Supply exact approved line items.');
  check(Number.isSafeInteger(d.vatBps)&&d.vatBps>=0&&d.vatBps<=3000&&d.vatConfirmed===true,'VAT needs confirmation.');
  const hero=asset(d.heroUrl);
  const rows=d.lines.map(x=>{
    check(['Beanies','Caps','Bucket hats'].includes(x.product)&&Number.isSafeInteger(x.quantity)&&x.quantity>=1&&x.quantity<=10000&&Number.isSafeInteger(x.unitPence)&&x.unitPence>0&&x.unitPence<50000,'Invalid confirmed item, quantity or unit price.');
    return {...x,net:x.quantity*x.unitPence};
  });
  check(rows.some(x=>x.product==='Beanies'),'No approved beanie to feature.');
  const net=rows.reduce((s,x)=>s+x.net,0), vat=Math.round(net*d.vatBps/10000), total=net+vat;
  const alt=d.nextBand;
  let next=null;
  if(alt) {
    check(rows.length===1&&rows[0].product==='Beanies'&&Number.isSafeInteger(alt.quantity)&&alt.quantity>rows[0].quantity&&alt.quantity<=10000&&Number.isSafeInteger(alt.unitPence)&&alt.unitPence>0&&alt.unitPence<50000&&alt.approved===true,'Next quantity band needs approval.');
    const altNet=alt.quantity*alt.unitPence;
    next={quantity:alt.quantity,unitPence:alt.unitPence,net:altNet,total:altNet+Math.round(altNet*d.vatBps/10000)};
    check(next.total>=total,'Next band costs less overall; return for review.');
  }
  const key=JSON.stringify([String(d.mondayId),d.approvedRevision,club,hero,sheet,rows.map(x=>[x.product,x.quantity,x.unitPence]),d.vatBps,next?[next.quantity,next.unitPence]:null,String(d.recipient||'').toLowerCase()]);
  const display=rows.map(x=>x.quantity+' '+x.product.toLowerCase()).join(' + ');
  const body='Hi '+first+',\n\nI’ve put the '+club+' quote on one page so it’s easy to share with the committee. '+display+' comes to '+money(total)+' including delivery'+(d.vatBps?' and VAT':'')+'.\n\nSee all the designs: '+sheet+'\n\nIf you’re happy to go ahead, here’s the order form: '+FORM+'\n\nMany thanks,\nKieran';
  return {club,first,sheet,hero,rows,net,vat,total,next,vatBps:d.vatBps,display,body,orderForm:FORM,revisionKey:crypto.createHash('sha256').update(key).digest('hex')};
}
function jpgSize(b) {
  check(Buffer.isBuffer(b)&&b.length>=16&&b.length<=2000000&&b[0]===255&&b[1]===216,'Hero must be a JPG under 2 MB.');
  for(let p=2;p+9<b.length;) {
    if(b[p++]!==255)break;
    while(b[p]===255)p++;
    const marker=b[p++], len=b.readUInt16BE(p);
    if((marker===192||marker===193||marker===194)&&len>=8){
      check(b[p+2]===8&&b[p+7]===3,'Use an RGB JPG for the featured beanie.');
      const h=b.readUInt16BE(p+3),w=b.readUInt16BE(p+5);
      check(w>0&&h>0&&w<=4000&&h<=4000,'Invalid hero dimensions.');
      return {w,h};
    }
    if(len<2)break;
    p+=len;
  }
  throw new Error('Could not read the hero JPG.');
}
const esc=s=>String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[’‘]/g,"'").replace(/[–—]/g,'-').replace(/[^\x20-\x7E£]/g,'').replace(/([\\()])/g,'\\$1').replace(/£/g,'\\243');
function render(q,jpg) {
  const {w,h}=jpgSize(jpg);
  const c=[], ann=[];
  const box=(x,y,w,h,col)=>c.push(col+' rg '+[x,y,w,h].join(' ')+' re f');
  const t=(s,x,y,size=11,b=false,fg='0.08 0.09 0.08')=>c.push(fg+' rg BT /'+(b?'F2':'F1')+' '+size+' Tf '+x+' '+y+' Td ('+esc(s)+') Tj ET');
  const link=(x,y,w,h,url)=>ann.push('<< /Type /Annot /Subtype /Link /Rect ['+[x,y,x+w,y+h].join(' ')+'] /Border [0 0 0] /A << /S /URI /URI ('+esc(url)+') >> >>');
  box(0,722,595,120,'0.07 0.08 0.07');box(0,720,595,3,'0.72 1 0.19');
  t('noggin',37,795,31,true,'1 1 1');t('CUSTOM HEADWEAR / CLUB QUOTE',334,797,10,true,'0.72 1 0.19');
  t(q.club,37,749, Math.min(30, Math.floor(900/Math.max(24,q.club.length))),true,'1 1 1');
  box(35,516,525,184,'0.94 0.96 0.93');box(44,525,223,166,'1 1 1');
  const s=Math.min(204/w,154/h),iw=w*s,ih=h*s;
  c.push('q '+iw+' 0 0 '+ih+' '+(155-iw/2)+' '+(608-ih/2)+' cm /Hero Do Q');
  t('FEATURED BEANIE',288,669,10,true);t('Your club design',288,642,22,true);
  t('Final proof for approval before production.',288,620,10);
  box(288,561,251,38,'0.72 1 0.19');t('VIEW ALL DESIGNS',305,575,14,true);link(288,561,251,38,q.sheet);
  const priceY=484;
  t('YOUR QUOTE',37,priceY,15,true);
  t(money(q.total)+' total',345,priceY,26,true);
  t('VAT and delivery included where applicable',345,467,8);
  let y=445;
  for(const x of q.rows) {t(x.quantity+' '+x.product+' x '+money(x.unitPence),42,y,11,true);t(money(x.net),442,y,11);y-=21;}
  t('Subtotal ex VAT: '+money(q.net)+'  |  VAT: '+money(q.vat)+'  |  Delivery included',42,y-8,9);
  if(q.next){t('Next approved band: '+q.next.quantity+' beanies at '+money(q.next.unitPence)+' each',42,y-35,10,true);t(money(q.next.net)+' ex VAT / '+money(q.next.total)+' including VAT and delivery',42,y-52,10);}
  box(35,164,525,119,'0.08 0.09 0.08');
  t('Headwear made to mean something.',51,248,20,true,'1 1 1');
  t('We’re Kieran and Conor, two brothers from rugby. Noggin makes headwear',51,224,11,false,'1 1 1');
  t('that brings teams together and makes it easier to talk about mental health.',51,207,11,false,'1 1 1');
  t('Usually 4–5 weeks from final proof approval and payment.',51,182,10,false,'0.72 1 0.19');
  box(37,92,190,42,'0.72 1 0.19');t('OPEN ORDER FORM',54,108,14,true);link(37,92,190,42,q.orderForm);
  t('We’ll send the final proof and invoice.',260,117,11);
  t('Money-back guarantee if unhappy with quality.',260,99,10);
  t('NOGGINSPORT.ORG',37,53,10,true);
  const content=Buffer.from(c.join('\n'),'ascii');
  const stream=(dict,b)=>Buffer.concat([Buffer.from('<< '+dict+' /Length '+b.length+' >>\nstream\n'),b,Buffer.from('\nendstream')]);
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Hero 7 0 R >> >> /Contents 6 0 R /Annots [8 0 R 9 0 R] >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',stream('',content),stream('/Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',jpg),...ann];
  const parts=[Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n','latin1')], offsets=[0];
  let pos=parts[0].length;
  for(const [i,obj] of objects.entries()){const b=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),Buffer.from(obj),Buffer.from('\nendobj\n')]);offsets.push(pos);parts.push(b);pos+=b.length;}
  parts.push(Buffer.from('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n'));
  return Buffer.concat(parts);
}
module.exports={assemble,render,money,asset};
