import {initializeApp} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,signOut} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {getFirestore,collection,onSnapshot,doc,setDoc,serverTimestamp} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
const app=initializeApp({apiKey:"AIzaSyD_recBEQb3-_zSX7csc2eDpovdMFCBnWw",authDomain:"kaikei-kyuryo-e6479.firebaseapp.com",projectId:"kaikei-kyuryo-e6479",storageBucket:"kaikei-kyuryo-e6479.firebasestorage.app",messagingSenderId:"928238559312",appId:"1:928238559312:web:5b5d4d2a4e89955f1db155"},"customers-private");
const auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id),Y=v=>"¥"+Math.round(v||0).toLocaleString("ja-JP");
let user=null,unsubscribe=null,unsubscribeNotes=null,records=[],customerNotes={},selected="";
const norm=s=>String(s||"").normalize("NFKC").trim().replace(/[\s　]+/g,"").replace(/(?:さま|様)$/,"").toLowerCase();
const text=(tag,value,className="")=>{const el=document.createElement(tag);el.textContent=String(value);if(className)el.className=className;return el};
function jstDay(d){try{const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(d));const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day}catch{return "日付不明"}}
function visitDay(r){return /^\d{4}-\d\d-\d\d$/.test(r.serviceDate||"")?r.serviceDate:jstDay(r.date)}
function bookingName(r){return String(r.bookingName||"").trim()}
function keyFor(r){const name=norm(bookingName(r));return name?r.store+"|"+name:""}
// Notes are separate private documents and never modify accounting/salary records.
const noteDocumentId=key=>encodeURIComponent(key);
function notesFor(key){const value=customerNotes[key];return value&&typeof value==="object"?value:{preferences:"",serviceMemo:""}}
async function saveCustomerNotes(key,preferences,serviceMemo,button,status){
 if(!user||!key)return;
 if(preferences.length>1000||serviceMemo.length>2000){status.textContent="メモが長すぎます。短くしてください。";return}
 const id=noteDocumentId(key);
 if(id.length>1450){status.textContent="お客様名が長すぎるため保存できません。";return}
 button.disabled=true;status.textContent="保存中…";
 try{
  await setDoc(doc(db,"users",user.uid,"customerNotes",id),{
   key,preferences,serviceMemo,updatedAt:serverTimestamp()
  });
  customerNotes[key]={preferences,serviceMemo};
  status.textContent="✓ お客様メモを保存しました。";
 }catch(e){status.textContent="保存できませんでした："+String(e?.code||"接続エラー")}
 finally{button.disabled=false}
}
function collect(){
 const groups=new Map(),unnamed=[];
 for(const rec of records){
  const key=keyFor(rec);
  if(!key){unnamed.push(rec);continue}
  if(!groups.has(key))groups.set(key,{key,name:bookingName(rec),store:rec.store,visits:[]});
  groups.get(key).visits.push(rec);
 }
 const items=[...groups.values()];
 for(const customer of items){
  customer.visits.sort((a,b)=>visitDay(b).localeCompare(visitDay(a))||String(b.date).localeCompare(String(a.date)));
  customer.last=visitDay(customer.visits[0]);
  customer.total=customer.visits.reduce((x,r)=>x+Number(r.total||0),0);
  customer.codes=[...new Set(customer.visits.map(v=>v.bookingCode).filter(Boolean))];
  customer.names=[...new Set(customer.visits.map(v=>bookingName(v)))];
 }
 items.sort((a,b)=>b.last.localeCompare(a.last)||a.name.localeCompare(b.name));
 return {items,unnamed};
}
function render(){
 if(!user)return;
 const {items,unnamed}=collect(),q=norm($("customerSearch").value),shown=items.filter(c=>!q||[c.name,c.store,...c.codes,...c.names].some(s=>norm(s).includes(q)));
 $("customerCount").textContent=items.length+"名の仮グループ ／ "+records.length+"件の会計";
 const list=$("customers");list.replaceChildren();
 if(!shown.length)list.append(text("p","該当するお客様はいません。","muted"));
 for(const c of shown){
  const b=text("button","");b.type="button";b.className="customer"+(selected===c.key?" selected":"");
  const top=text("div","");top.className="row";top.append(text("b",c.name+" 様"),text("span",c.visits.length+"件","pill"));b.append(top);
  b.append(text("div",c.store+" ／ 最終来店 "+c.last,"stats"));
  b.onclick=()=>{selected=c.key;render();$("customerDetailsCard").scrollIntoView({behavior:"smooth",block:"start"})};
  list.append(b);
 }
 const count=$("unnamed");count.replaceChildren();
 count.append(text("p",unnamed.length+"件（名前が未入力の履歴）"));
 if(unnamed.length){const recent=unnamed.slice().sort((a,b)=>visitDay(b).localeCompare(visitDay(a))).slice(0,5);
  for(const r of recent)count.append(text("div",visitDay(r)+" ／ "+r.store+" ／ "+r.course+"分 ／ "+Y(r.total),"muted"));
 }
 const current=items.find(c=>c.key===selected);
 $("detailsTitle").textContent=current?current.name+" 様の来店履歴":"お客様を選んでください";
 const detail=$("details");detail.replaceChildren();
 if(!current){detail.append(text("p","お客様を選ぶと来店履歴が表示されます。","muted"));return}
 const summary=text("div","","summary");
 summary.append(text("div","店舗："+current.store));
 summary.append(text("div","来店回数："+current.visits.length+"回"));
 summary.append(text("div","最終来店："+current.last));
 summary.append(text("div","会計の合計："+Y(current.total),"amount"));
 if(current.codes.length)summary.append(text("div","会員番号："+current.codes.join(" ／ "),"muted"));
 if(current.names.length>1)summary.append(text("p","名前の表記が異なる記録を含みます。同じ方か確認してください。","muted"));
 detail.append(summary);
 const note=notesFor(current.key);
 const panel=text("section","","memoPanel");
 panel.append(text("h3","好み・接客メモ（自分専用）"));
 const preferencesLabel=text("label","お客様の好み");
 const preferencesInput=document.createElement("textarea");
 preferencesInput.placeholder="例：会話の雰囲気・好きな飲み物・リクエスト";
 preferencesInput.maxLength=1000;preferencesInput.rows=3;preferencesInput.value=note.preferences||"";
 preferencesLabel.append(preferencesInput);
 const memoLabel=text("label","次回の接客メモ");
 const memoInput=document.createElement("textarea");
 memoInput.placeholder="例：前回の話題・次回確認したいこと";
 memoInput.maxLength=2000;memoInput.rows=3;memoInput.value=note.serviceMemo||"";
 memoLabel.append(memoInput);
 const saveButton=text("button","このお客様のメモを保存","primary");
 saveButton.type="button";
 const status=text("p","","muted message");status.setAttribute("role","status");
 saveButton.onclick=()=>saveCustomerNotes(current.key,preferencesInput.value.trim(),memoInput.value.trim(),saveButton,status);
 panel.append(preferencesLabel,memoLabel,saveButton,status);
 detail.append(panel);
 detail.append(text("h3","来店履歴"));
 for(const r of current.visits){
  const card=text("div","","visit");
  const head=text("div","","row");head.append(text("strong",visitDay(r)),text("strong",Y(r.total)));card.append(head);
  card.append(text("div",r.store+" ／ "+r.course+"分 "+(r.mode||"通常"),"label"));
  if(r.bookingTime)card.append(text("div","予約時刻："+r.bookingTime,"muted"));
  if(r.hotelName||r.area)card.append(text("div","場所："+[r.hotelName,r.area].filter(Boolean).join("／"),"muted"));
  if(r.bookingCode)card.append(text("div","会員番号："+r.bookingCode,"muted"));
  if(r.memo)card.append(text("div","メモ："+r.memo,"muted"));
  detail.append(card);
 }
}
function attach(){
 if(!user)return;
 const uid=user.uid;
 unsubscribeNotes=onSnapshot(collection(db,"users",uid,"customerNotes"),snapshot=>{
  if(user?.uid!==uid)return;
  customerNotes=Object.fromEntries(snapshot.docs.map(item=>item.data()).filter(v=>v&&typeof v.key==="string").map(v=>[v.key,{preferences:String(v.preferences||""),serviceMemo:String(v.serviceMemo||"")}]));
  render();
 },e=>{$("syncStatus").textContent="メモを読み込めません："+String(e?.code||"接続エラー");$("syncStatus").classList.add("error")});
 unsubscribe=onSnapshot(collection(db,"users",uid,"accountingRecords"),snapshot=>{
  if(user?.uid!==uid)return;
  records=snapshot.docs.map(d=>d.data()).filter(d=>!d.deleted&&d.record&&typeof d.record.id==="string").map(d=>d.record);
  $("syncStatus").textContent="会計履歴を自動同期中";render();
 },e=>{$("syncStatus").textContent="読み込みできません："+(e?.code||"接続エラー");$("syncStatus").classList.add("error")});
}
function cleanup(){if(unsubscribe){unsubscribe();unsubscribe=null}if(unsubscribeNotes){unsubscribeNotes();unsubscribeNotes=null}records=[];customerNotes={};selected="";$("privateContent").classList.add("hidden");$("authGate").classList.remove("hidden")}
$("customerSearch").addEventListener("input",render);
$("refresh").onclick=()=>{if(user){if(unsubscribe){unsubscribe();unsubscribe=null}if(unsubscribeNotes){unsubscribeNotes();unsubscribeNotes=null}attach()}};
$("login").onclick=async()=>{try{await signInWithPopup(auth,new GoogleAuthProvider())}catch(e){$("loginStatus").textContent="ログインできません："+(e?.code||"接続エラー")}};
$("logout").onclick=()=>signOut(auth);
onAuthStateChanged(auth,next=>{
 cleanup();user=next;
 if(!next)return;
 $("authGate").classList.add("hidden");$("privateContent").classList.remove("hidden");
 $("accountName").textContent=next.displayName||"Googleログイン中";
 $("syncStatus").textContent="会計履歴を読み込み中…";attach();
});