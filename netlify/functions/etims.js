// KRA eTIMS (OSCU) bridge. Env vars: ETIMS_TIN, ETIMS_DVC, ETIMS_BHF (default 00), ETIMS_CMC (after init),
// ETIMS_BASE, ETIMS_CLS, ETIMS_ORIGIN, ETIMS_QR_BASE, SUPABASE_URL, SUPABASE_ANON_KEY
const E=process.env;
const BASE=E.ETIMS_BASE||'https://etims-api-sbx.kra.go.ke';
const TIN=E.ETIMS_TIN,BHF=E.ETIMS_BHF||'00',CLS=E.ETIMS_CLS||'',ORIGIN=E.ETIMS_ORIGIN||'CN';
const json=(s,b)=>({statusCode:s,headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
const r2=n=>Math.round(n*100)/100;
const cd=id=>'KE2NTU'+String(id).replace(/\W/g,'').slice(-7).padStart(7,'0');
const nb=iso=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(iso)).map(x=>[x.type,x.value]));return p.year+p.month+p.day+p.hour+p.minute+p.second;};
async function kra(path,body){
  const h={'Content-Type':'application/json',tin:TIN,bhfId:BHF};if(E.ETIMS_CMC)h.cmcKey=E.ETIMS_CMC;
  const r=await fetch(BASE+path,{method:'POST',headers:h,body:JSON.stringify({tin:TIN,bhfId:BHF,cmcKey:E.ETIMS_CMC,...body})});
  const t=await r.text();try{return JSON.parse(t);}catch{throw new Error('KRA replied: '+t.slice(0,200));}
}
exports.handler=async ev=>{
  if(ev.httpMethod!=='POST')return json(405,{error:'POST only'});
  try{
    const tok=(ev.headers.authorization||'').replace('Bearer ','');
    const u=await fetch(E.SUPABASE_URL+'/auth/v1/user',{headers:{apikey:E.SUPABASE_ANON_KEY,Authorization:'Bearer '+tok}});
    if(!u.ok)return json(401,{error:'Not signed in'});
    if(!TIN||!E.ETIMS_DVC)return json(500,{error:'Set ETIMS_TIN and ETIMS_DVC in Netlify'});
    const b=JSON.parse(ev.body||'{}');
    if(b.action==='init')return json(200,await kra('/selectInitOsdcInfo',{dvcSrlNo:E.ETIMS_DVC}));
    if(b.action==='classes'){const j=await kra('/selectItemClsList',{lastReqDt:'20180101000000'});const q=(b.q||'').toLowerCase();
      return json(200,{resultCd:j.resultCd,resultMsg:j.resultMsg,list:((j.data&&j.data.itemClsList)||[]).filter(x=>(x.itemClsNm||'').toLowerCase().includes(q)).slice(0,40)});}
    if(b.action!=='sale')return json(400,{error:'Unknown action'});
    if(!CLS)return json(500,{error:'Set ETIMS_CLS (item class code). Use action "classes" to find it.'});
    const s=b.sale,refund=b.type==='R',now=nb(new Date().toISOString());
    for(const i of s.items){   // items must exist at KRA first; code 994 = already registered
      const j=await kra('/saveItem',{itemCd:cd(i.id),itemClsCd:CLS,itemTyCd:'2',itemNm:i.name,itemStdNm:i.name,orgnNatCd:ORIGIN,pkgUnitCd:'NT',qtyUnitCd:'U',taxTyCd:'D',btchNo:null,bcd:null,dftPrc:i.price,grpPrcL1:i.price,grpPrcL2:i.price,grpPrcL3:i.price,grpPrcL4:i.price,grpPrcL5:i.price,addInfo:null,sftyQty:0,isrcAplcbYn:'N',useYn:'Y',regrNm:'POS',regrId:'POS',modrNm:'POS',modrId:'POS'});
      if(!['000','994'].includes(j.resultCd))return json(200,{ok:false,code:j.resultCd,msg:'saveItem: '+j.resultMsg});
    }
    const lines=s.items.map((i,n)=>{const sup=r2(i.price*i.qty),dc=s.sub>0?r2(s.discount*sup/s.sub):0,net=r2(sup-dc);
      return{itemSeq:n+1,itemCd:cd(i.id),itemClsCd:CLS,itemNm:i.name,bcd:null,pkgUnitCd:'NT',pkg:i.qty,qtyUnitCd:'U',qty:i.qty,prc:i.price,splyAmt:sup,dcRt:s.sub>0?r2(s.discount/s.sub*100):0,dcAmt:dc,isrccCd:null,isrccNm:null,isrcRt:null,isrcAmt:null,taxTyCd:'D',taxblAmt:net,taxAmt:0,totAmt:net};});
    const tot=r2(lines.reduce((a,l)=>a+l.totAmt,0));
    const pmt=s.credit?(s.credit.paid>0?'03':'02'):({cash:'01',card:'05',mpesa:'06'}[s.payMethod]||'07');
    const body={invcNo:b.invcNo,orgInvcNo:refund?b.orgInvcNo:0,custTin:/^[AP]\d{9}[A-Z]$/.test(s.pin||'')?s.pin:null,custNm:s.customer||null,salesTyCd:'N',rcptTyCd:refund?'R':'S',pmtTyCd:pmt,salesSttsCd:refund?'05':'02',cfmDt:nb(s.time),salesDt:nb(s.time).slice(0,8),stockRlsDt:nb(s.time),cnclReqDt:refund?now:null,cnclDt:refund?now:null,rfdDt:refund?now:null,rfdRsnCd:refund?'06':null,totItemCnt:lines.length,
      taxblAmtA:0,taxblAmtB:0,taxblAmtC:0,taxblAmtD:tot,taxblAmtE:0,taxRtA:0,taxRtB:0,taxRtC:0,taxRtD:0,taxRtE:0,taxAmtA:0,taxAmtB:0,taxAmtC:0,taxAmtD:0,taxAmtE:0,totTaxblAmt:tot,totTaxAmt:0,totAmt:tot,prchrAcptcYn:'N',remark:null,regrId:'POS',regrNm:'POS',modrId:'POS',modrNm:'POS',
      receipt:{custTin:null,custMblNo:s.phone||null,rptNo:b.invcNo,trdeNm:'',adrs:'',topMsg:'',btmMsg:'',prchrAcptcYn:'N'},itemList:lines};
    const j=await kra('/saveTrnsSalesOsdc',body);
    if(j.resultCd!=='000')return json(200,{ok:false,code:j.resultCd,msg:j.resultMsg});
    const d=j.data||{};
    return json(200,{ok:true,receipt:{rcptNo:d.rcptNo,totRcptNo:d.totRcptNo,intrlData:d.intrlData,rcptSign:d.rcptSign,sdcId:d.sdcId,mrcNo:d.mrcNo,sdcDate:d.vsdcRcptPbctDate},
      qr:(E.ETIMS_QR_BASE||'https://etims-sbx.kra.go.ke/common/link/etims/receipt/indexEtimsReceptData')+'?Data='+TIN+BHF+(d.rcptSign||'')});
  }catch(e){return json(500,{error:e.message});}
};
