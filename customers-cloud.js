import {initializeApp} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,signOut} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {getFirestore,collection,onSnapshot,doc,setDoc,serverTimestamp} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
const app=initializeApp({apiKey:"AIzaSyD_recBEQb3-_zSX7csc2eDpovdMFCBnWw",authDomain:"kaikei-kyuryo-e6479.firebaseapp.com",projectId:"kaikei-kyuryo-e6479",storageBucket:"kaikei-kyuryo-e6479.firebasestorage.app",messagingSenderId:"928238559312",appId:"1:928238559312:web:5b5d4d2a4e89955f1db155"},"customers-private");
const auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id),Y=v=>"¥"+Math.round(v||0).toLocaleString("ja-JP");
let user=null,unsubscribe=null,unsubscribeNotes=null,unsubscribeVisits=null,records=[],customerNotes={},visitNotes={},selected="",favoriteOnly=false;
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
  },{merge:true});
  customerNotes[key]={...customerNotes[key],preferences,serviceMemo};
  status.textContent="✓ お客様メモを保存しました。";
 }catch(e){status.textContent="保存できませんでした："+String(e?.code||"接続エラー")}
 finally{button.disabled=false}
}
// All customer extras live outside accountingRecords: no recalculations and no irreversible edits.
function dayToUTC(day){if(!/^\d{4}-\d\d-\d\d$/.test(day))return null;const d=Date.parse(day+"T12:00:00Z");return Number.isFinite(d)?d:null}
function dayDifference(a,b){const x=dayToUTC(a),y=dayToUTC(b);return x!==null&&y!==null?Math.round((x-y)/86400000):null}
function aliasOwners(){
 const owners=new Map();
 for(const [target,profile] of Object.entries(customerNotes)){
  if(!profile||!Array.isArray(profile.aliases))continue;
  for(const alias of profile.aliases){
   if(typeof alias!=="string"||alias===target||owners.has(alias))continue;
   owners.set(alias,target);
  }
 }
 return owners;
}
function collect(){
 const raw=new Map(),unnamed=[];
 for(const rec of records){
  const key=keyFor(rec);
  if(!key){unnamed.push(rec);continue}
  if(!raw.has(key))raw.set(key,{key,name:bookingName(rec),store:rec.store,visits:[]});
  raw.get(key).visits.push(rec);
 }
 const owner=aliasOwners(),groups=new Map();
 for(const [key,person] of raw){
  // Aliases only apply within the same shop, and only to an explicitly chosen existing target.
  const target=owner.get(key);
  const main=target&&raw.has(target)&&target.split("|")[0]===person.store?target:key;
  if(!groups.has(main)){
   const targetRecord=raw.get(main)||person;
   groups.set(main,{key:main,name:targetRecord.name,store:targetRecord.store,visits:[],sourceKeys:[],favorite:!!customerNotes[main]?.favorite});
  }
  const group=groups.get(main);group.visits.push(...person.visits);group.sourceKeys.push(key);
 }
 const items=[...groups.values()];
 for(const c of items){
  c.visits.sort((a,b)=>visitDay(b).localeCompare(visitDay(a))||String(b.date).localeCompare(String(a.date)));
  c.last=visitDay(c.visits[0]);
  c.total=c.visits.reduce((x,r)=>x+(Number(r.total)||0),0);
  c.codes=[...new Set(c.visits.map(v=>v.bookingCode).filter(Boolean))];
  c.names=[...new Set(c.visits.map(v=>bookingName(v)))];
  c.sourceKeys=[...new Set(c.sourceKeys)];
  const days=[...new Set(c.visits.map(visitDay).filter(d=>dayToUTC(d)!==null))].sort().reverse();
  c.lastGap=days.length>1?dayDifference(days[0],days[1]):null;
  const intervals=days.slice(0,-1).map((day,i)=>dayDifference(day,days[i+1])).filter(v=>v!==null&&v>=0);
  c.averageGap=intervals.length?Math.round(intervals.reduce((a,b)=>a+b,0)/intervals.length):null;
 }
 items.sort((a,b)=>Number(b.favorite)-Number(a.favorite)||b.last.localeCompare(a.last)||a.name.localeCompare(b.name));
 return {items,unnamed};
}
function saveStatus(e,message){e.textContent=message;e.classList.toggle("error",message.includes("できません")||message.includes("エラー"))}
async function toggleFavorite(customer,button){
 if(!user)return;button.disabled=true;
 const key=customer.key,next=!customer.favorite;
 try{
  await setDoc(doc(db,"users",user.uid,"customerNotes",noteDocumentId(key)),{key,favorite:next,updatedAt:serverTimestamp()},{merge:true});
  customerNotes[key]={...customerNotes[key],favorite:next};render();
 }catch(e){button.disabled=false;alert("お気に入りを更新できませんでした："+String(e?.code||"接続エラー"))}
}
async function mergeCustomerNames(customer,sourceKey,button,status){
 if(!user||sourceKey===customer.key)return;
 const {items}=collect();
 const source=items.find(c=>c.key===sourceKey);
 if(!source||source.store!==customer.store||!window.confirm("「"+source.name+"」の来店履歴を「"+customer.name+"」にまとめますか？\n元の会計履歴・金額・お客様名は変更しません。後から解除できます。"))return;
 const profile=notesFor(customer.key),aliases=[...new Set([...(profile.aliases||[]),sourceKey])];
 button.disabled=true;saveStatus(status,"統合を保存しています…");
 try{
  await setDoc(doc(db,"users",user.uid,"customerNotes",noteDocumentId(customer.key)),{key:customer.key,aliases,updatedAt:serverTimestamp()},{merge:true});
  customerNotes[customer.key]={...customerNotes[customer.key],aliases};
  render();
 }catch(e){button.disabled=false;saveStatus(status,"統合を保存できませんでした："+String(e?.code||"接続エラー"))}
}
async function unmergeCustomerName(customer,sourceKey,button,status){
 if(!user||!window.confirm("この名前の統合を解除しますか？\n来店履歴は元の名前別に表示されます。"))return;
 const aliases=(notesFor(customer.key).aliases||[]).filter(x=>x!==sourceKey);
 button.disabled=true;saveStatus(status,"解除しています…");
 try{
  await setDoc(doc(db,"users",user.uid,"customerNotes",noteDocumentId(customer.key)),{key:customer.key,aliases,updatedAt:serverTimestamp()},{merge:true});
  customerNotes[customer.key]={...customerNotes[customer.key],aliases};
  render();
 }catch(e){button.disabled=false;saveStatus(status,"解除できませんでした："+String(e?.code||"接続エラー"))}
}
async function saveVisitMemo(rec,content,button,status){
 if(!user||!rec?.id)return;
 if(content.length>1500){saveStatus(status,"メモは1500文字以内で入力してください。");return}
 button.disabled=true;saveStatus(status,"保存中…");
 try{
  await setDoc(doc(db,"users",user.uid,"customerVisitNotes",rec.id),{memo:content,updatedAt:serverTimestamp()},{merge:true});
  visitNotes[rec.id]=content;saveStatus(status,"✓ 来店メモを保存しました。");
 }catch(e){saveStatus(status,"メモを保存できませんでした："+String(e?.code||"接続エラー"))}
 finally{button.disabled=false}
}
function appendVisitCard(detail,r){
 const card=text("article","","visit");
 const head=text("div","","row");head.append(text("strong",visitDay(r)),text("strong",Y(r.total)));card.append(head);
 card.append(text("div",r.store+" ／ "+r.course+"分 "+(r.mode||"通常"),"label"));
 if(r.bookingTime)card.append(text("div","予約時刻："+r.bookingTime,"muted"));
 if(r.hotelName||r.area)card.append(text("div","場所："+[r.hotelName,r.area].filter(Boolean).join("／"),"muted"));
 if(r.bookingCode)card.append(text("div","会員番号："+r.bookingCode,"muted"));
 if(r.memo)card.append(text("div","会計メモ："+r.memo,"muted"));
 const note=document.createElement("details");note.className="visitNote";
 const summary=text("summary",visitNotes[r.id]?"✏️ この日のメモあり（タップして編集）":"＋ この日のメモを追加");note.append(summary);
 const input=document.createElement("textarea");input.value=visitNotes[r.id]||"";input.maxLength=1500;input.placeholder="この日の会話・次回への申し送りなど";note.append(input);
 const save=text("button","メモを保存","candy");save.type="button";
 const status=text("p","","muted");status.setAttribute("role","status");
 save.onclick=async()=>{await saveVisitMemo(r,input.value.trim(),save,status);if(!status.classList.contains("error"))summary.textContent=input.value.trim()?"✏️ この日のメモあり（タップして編集）":"＋ この日のメモを追加"};
 note.append(save,status);card.append(note);detail.append(card);
}
function render(){
 if(!user)return;
 const {items,unnamed}=collect(),q=norm($("customerSearch").value);
 const shown=items.filter(c=>(!favoriteOnly||c.favorite)&&(!q||[c.name,c.store,...c.codes,...c.names].some(s=>norm(s).includes(q))));
 $("filterAll").classList.toggle("active",!favoriteOnly);$("filterFavorite").classList.toggle("active",favoriteOnly);
 $("customerCount").textContent=items.length+"名 ／ "+records.length+"件の来店記録";
 const list=$("customers");list.replaceChildren();
 if(!shown.length)list.append(text("p","該当するお客様はいません。","muted"));
 for(const c of shown){
  const b=text("button","");b.type="button";b.className="customer"+(selected===c.key?" selected":"");
  const top=text("div","","row"),title=text("span","");
  if(c.favorite)title.append(text("span","★","favoriteSmall"));
  title.append(text("b",c.name+" 様"));top.append(title,text("span",c.visits.length+"回","pill"));b.append(top);
  const gap=c.lastGap!==null?" ／ 前回から"+c.lastGap+"日":"";
  b.append(text("div",c.store+" ／ 最終 "+c.last+gap,"stats"));
  b.onclick=()=>{selected=c.key;render();$("customerDetailsCard").scrollIntoView({behavior:"smooth",block:"start"})};
  list.append(b);
 }
 const missing=$("unnamed");missing.replaceChildren();
 missing.append(text("p",unnamed.length+"件（お客様名未入力）"));
 for(const r of unnamed.slice().sort((a,b)=>visitDay(b).localeCompare(visitDay(a))).slice(0,5))missing.append(text("div",visitDay(r)+" ／ "+r.store+" ／ "+r.course+"分 ／ "+Y(r.total),"muted"));
 const current=items.find(c=>c.key===selected);
 $("detailsTitle").textContent=current?"お客様プロフィール 🌼":"お客様を選んでください";
 const detail=$("details");detail.replaceChildren();
 if(!current){detail.append(text("p","一覧からお客様を選ぶと、前回の来店情報やメモが見られます。","muted"));return}
 const profile=text("div","","profileHeader"),title=text("h3",current.name+" 様","profileName");
 const fav=text("button",current.favorite?"★ お気に入り済み":"☆ お気に入り",current.favorite?"favorite active":"favorite");
 fav.type="button";fav.setAttribute("aria-pressed",String(current.favorite));fav.onclick=()=>toggleFavorite(current,fav);
 profile.append(title,fav);detail.append(profile);
 const last=current.visits[0],note=notesFor(current.key);
 // Important details first: last visit and a short reminder for the next appointment.
 const prev=text("section","","previous");
 prev.append(text("strong","🕒 前回の来店"));
 const visitMain=text("div",visitDay(last)+"　"+last.store+"　"+last.course+"分","previousMain");prev.append(visitMain);
 const location=[last.hotelName,last.area].filter(Boolean).join(" ／ ");
 if(location)prev.append(text("div","場所： "+location,"meta"));
 if(last.bookingTime)prev.append(text("div","時間： "+last.bookingTime,"meta"));
 prev.append(text("div","会計： "+Y(last.total),"meta"));
 const latestMemo=visitNotes[last.id]||last.memo||"";
 if(latestMemo)prev.append(text("div","前回メモ： "+latestMemo,"lastMemo"));
 detail.append(prev);
 const reminder=text("section","","reminderPanel");
 const reminderTop=text("div","","row");
 reminderTop.append(text("strong","💚 次回覚えておくこと"));
 const editReminder=text("button","編集","candy");editReminder.type="button";
 reminderTop.append(editReminder);reminder.append(reminderTop);
 const reminderValue=text("p",note.serviceMemo||"まだメモはありません。","reminderValue");
 reminder.append(reminderValue);
 const reminderEditor=document.createElement("div");reminderEditor.className="hidden";
 const reminderInput=document.createElement("textarea");reminderInput.value=note.serviceMemo||"";reminderInput.maxLength=2000;reminderInput.rows=3;reminderInput.placeholder="次回に覚えておきたいこと";
 const reminderSave=text("button","保存する","primary");reminderSave.type="button";
 const reminderStatus=text("p","","muted message");reminderStatus.setAttribute("role","status");
 reminderSave.onclick=async()=>{await saveCustomerNotes(current.key,note.preferences||"",reminderInput.value.trim(),reminderSave,reminderStatus);
  if(reminderStatus.textContent.startsWith("✓")){reminderValue.textContent=reminderInput.value.trim()||"まだメモはありません。";reminderEditor.classList.add("hidden");reminderValue.classList.remove("hidden")}};
 reminderEditor.append(reminderInput,reminderSave,reminderStatus);reminder.append(reminderEditor);
 editReminder.onclick=()=>{const opened=reminderEditor.classList.toggle("hidden")===false;reminderValue.classList.toggle("hidden",opened);editReminder.textContent=opened?"閉じる":"編集"};
 detail.append(reminder);
 const quick=text("div","","quickStats");
 for(const [name,value] of [["来店",current.visits.length+"回"],["最終来店",current.last],["平均間隔",current.averageGap!==null?"約"+current.averageGap+"日":"—"]]){
  const stat=text("div","","quickStat");stat.append(text("span",name),text("strong",value));quick.append(stat);
 }
 detail.append(quick);
 // Keep only two memo types: customer-wide notes and per-visit notes.
 const overall=document.createElement("details");overall.className="foldPanel";
 const overallTitle=text("summary","📝 お客様全体のメモ・好み");overall.append(overallTitle);
 const noteBox=text("section","","memoPanel");
 const preferencesLabel=text("label","好み・リクエスト");
 const preferencesInput=document.createElement("textarea");preferencesInput.value=note.preferences||"";preferencesInput.maxLength=1000;preferencesInput.rows=2;
 preferencesInput.placeholder="好きな話題やリクエスト";preferencesLabel.append(preferencesInput);
 const overallReminderLabel=text("label","次回覚えておくこと");
 const overallReminderInput=document.createElement("textarea");overallReminderInput.value=note.serviceMemo||"";overallReminderInput.maxLength=2000;overallReminderInput.rows=2;
 overallReminderInput.placeholder="次回に覚えておきたいこと";overallReminderLabel.append(overallReminderInput);
 const overallSave=text("button","お客様メモを保存","primary");overallSave.type="button";
 const overallStatus=text("p","","muted message");overallStatus.setAttribute("role","status");
 overallSave.onclick=async()=>{await saveCustomerNotes(current.key,preferencesInput.value.trim(),overallReminderInput.value.trim(),overallSave,overallStatus);
  if(overallStatus.textContent.startsWith("✓"))reminderValue.textContent=overallReminderInput.value.trim()||"まだメモはありません。"};
 noteBox.append(preferencesLabel,overallReminderLabel,overallSave,overallStatus);overall.append(noteBox);
 detail.append(overall);
 const aliases=text("section","","aliasBox");aliases.append(text("h3","🔗 同じお客様の名前をまとめる"));
 aliases.append(text("p","統合しても会計履歴の名前や金額は変更しません。違う人は統合しないでください。","muted"));
 const merged=current.sourceKeys.filter(key=>key!==current.key);
 for(const key of merged){
  const row=text("div","","aliasRow");
  const name=key.split("|").slice(1).join("|");
  row.append(text("span","✓ "+name),text("button","統合を解除"));
  const b=row.lastChild;b.type="button";
  const st=text("p","","muted");b.onclick=()=>unmergeCustomerName(current,key,b,st);
  aliases.append(row,st);
 }
 const candidates=items.filter(c=>c.store===current.store&&c.key!==current.key&&c.sourceKeys.length===1&&!c.sourceKeys.includes(current.key));
 if(candidates.length){
  const sel=document.createElement("select");sel.setAttribute("aria-label","統合する名前");
  sel.append(new Option("同じお客様の名前を選ぶ",""));
  for(const c of candidates)sel.append(new Option(c.name+"（"+c.visits.length+"件）",c.key));
  const button=text("button","選んだ名前をまとめる","candy");button.type="button";
  const message=text("p","","muted");message.setAttribute("role","status");
  button.onclick=()=>{if(!sel.value){saveStatus(message,"統合する名前を選んでください。");return}mergeCustomerNames(current,sel.value,button,message)};
  aliases.append(sel,button,message);
 }else if(!merged.length)aliases.append(text("p","同じ店舗に統合候補がありません。","muted"));
 const aliasFold=document.createElement("details");aliasFold.className="foldPanel";
 aliasFold.append(text("summary","🔗 名前をまとめる・解除する"));
 aliasFold.append(aliases);detail.append(aliasFold);
 const historyFold=document.createElement("details");historyFold.className="foldPanel historyFold";
 historyFold.append(text("summary","📅 来店履歴・その日のメモ（"+current.visits.length+"件）"));
 for(const r of current.visits)appendVisitCard(historyFold,r);
 detail.append(historyFold);
}
function attach(){
 if(!user)return;
 const uid=user.uid;
 unsubscribeNotes=onSnapshot(collection(db,"users",uid,"customerNotes"),snapshot=>{
  if(user?.uid!==uid)return;
  customerNotes=Object.fromEntries(snapshot.docs.map(item=>item.data()).filter(v=>v&&typeof v.key==="string").map(v=>[v.key,{preferences:String(v.preferences||""),serviceMemo:String(v.serviceMemo||""),favorite:!!v.favorite,aliases:Array.isArray(v.aliases)?v.aliases.filter(x=>typeof x==="string"):[]}]));
  render();
 },e=>{$("syncStatus").textContent="メモを読み込めません："+String(e?.code||"接続エラー");$("syncStatus").classList.add("error")});
 unsubscribeVisits=onSnapshot(collection(db,"users",uid,"customerVisitNotes"),snapshot=>{
  if(user?.uid!==uid)return;
  visitNotes=Object.fromEntries(snapshot.docs.map(item=>[item.id,String(item.data().memo||"")]));
  render();
 },e=>{$("syncStatus").textContent="来店メモを読み込めません："+String(e?.code||"接続エラー");$("syncStatus").classList.add("error")});
 unsubscribe=onSnapshot(collection(db,"users",uid,"accountingRecords"),snapshot=>{
  if(user?.uid!==uid)return;
  records=snapshot.docs.map(d=>d.data()).filter(d=>!d.deleted&&d.record&&typeof d.record.id==="string").map(d=>d.record);
  $("syncStatus").textContent="会計履歴を自動同期中";render();
 },e=>{$("syncStatus").textContent="読み込みできません："+(e?.code||"接続エラー");$("syncStatus").classList.add("error")});
}
function cleanup(){if(unsubscribe){unsubscribe();unsubscribe=null}if(unsubscribeNotes){unsubscribeNotes();unsubscribeNotes=null}if(unsubscribeVisits){unsubscribeVisits();unsubscribeVisits=null}records=[];customerNotes={};visitNotes={};selected="";favoriteOnly=false;$("privateContent").classList.add("hidden");$("authGate").classList.remove("hidden")}
$("customerSearch").addEventListener("input",render);
$("filterAll").onclick=()=>{favoriteOnly=false;render()};
$("filterFavorite").onclick=()=>{favoriteOnly=true;render()};
$("refresh").onclick=()=>{if(user){if(unsubscribe){unsubscribe();unsubscribe=null}if(unsubscribeNotes){unsubscribeNotes();unsubscribeNotes=null}if(unsubscribeVisits){unsubscribeVisits();unsubscribeVisits=null}attach()}};
$("login").onclick=async()=>{try{await signInWithPopup(auth,new GoogleAuthProvider())}catch(e){$("loginStatus").textContent="ログインできません："+(e?.code||"接続エラー")}};
$("logout").onclick=()=>signOut(auth);
onAuthStateChanged(auth,next=>{
 cleanup();user=next;
 if(!next)return;
 $("authGate").classList.add("hidden");$("privateContent").classList.remove("hidden");
 $("accountName").textContent=next.displayName||"Googleログイン中";
 $("syncStatus").textContent="会計履歴を読み込み中…";attach();
});