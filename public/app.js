// Limpeza de migração: descarta qualquer documento/arquivo persistido por versões antigas.
(function clearLegacyDocuments(){
  try {
    for (const key of Object.keys(localStorage)) {
      if (/document|arquivo|file|pdf|editor-draft/i.test(key)) localStorage.removeItem(key);
    }
  } catch (_) {}
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (/document|arquivo|file|pdf|editor-draft/i.test(key)) sessionStorage.removeItem(key);
    }
  } catch (_) {}
  try {
    if (indexedDB.databases) indexedDB.databases().then(list => list
      .filter(db => /alfredo|document|arquivo|pdf|file/i.test(db.name || ""))
      .forEach(db => indexedDB.deleteDatabase(db.name)));
  } catch (_) {}
})();
const $ = id => document.getElementById(id);
const state = { mode:"reading", documentText:"", readingText:"", messages:[], quiz:0, professorQuestion:null };
const HISTORY_KEY="alfredo-chat-v2";
const SPEECH_RATE_KEY="alfredo-speech-rate";
try{const savedRate=localStorage.getItem(SPEECH_RATE_KEY);if(savedRate&&["0.7","0.85","1","1.2","1.5"].includes(savedRate)){$("speedSelect").value=savedRate;$("readerSpeedSelect").value=savedRate;}}catch(_){}
function applySpeechRate(value){
  $("speedSelect").value=value;
  const readerSpeed=$("readerSpeedSelect");
  if(readerSpeed)readerSpeed.value=value;
  try{localStorage.setItem(SPEECH_RATE_KEY,value);}catch(_){}
  if(speechQueue.length&&("speechSynthesis"in window)&&speechSynthesis.speaking){
    const wasPaused=speechSynthesis.paused;
    speechSynthesis.cancel();speechIndex=Math.max(0,speechIndex-1);
    if(!wasPaused)speakNext();
  }
}
$("speedSelect").addEventListener("change",()=>applySpeechRate($("speedSelect").value));
$("readerSpeedSelect").addEventListener("change",()=>applySpeechRate($("readerSpeedSelect").value));
if(window.pdfjsLib)pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

function addMessage(role,content,save=true,timestamp=new Date().toISOString()){
  const node=document.createElement("article");node.className="message "+role;
  const avatar=document.createElement("div");avatar.className="avatar";avatar.textContent=role==="assistant"?"A":"Você";
  const bubble=document.createElement("div");bubble.className="bubble";bubble.textContent=content;
  const details=document.createElement("time");details.className="message-time";
  if(timestamp){const date=new Date(timestamp);if(!Number.isNaN(date.getTime())){details.dateTime=date.toISOString();details.textContent=date.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});}else details.textContent="Data/hora não disponível";}
  else details.textContent="Data/hora não registrada";
  const body=document.createElement("div");body.className="message-body";body.append(bubble,details);
  node.append(avatar,body);
  const messages=$("messages");
  if(role==="user"||!messages.firstElementChild)messages.prepend(node);
  else if(messages.firstElementChild.classList.contains("user"))messages.insertBefore(node,messages.firstElementChild.nextElementSibling);
  else messages.prepend(node);
  if(save){state.messages.push({role,content,timestamp});try{localStorage.setItem(HISTORY_KEY,JSON.stringify(state.messages.slice(-80)));}catch(_){}}
  // Mantem a pergunta mais recente e a resposta no topo da area rolavel.
  requestAnimationFrame(()=>messages.scrollTo({top:0,behavior:"smooth"}));
  if(role==="assistant"){const listen=document.createElement("button");listen.type="button";listen.className="listen-message";listen.textContent="🔊 Ouvir resposta";listen.addEventListener("click",()=>speakText(content));body.append(listen);if(state.mode==="teacher"&&!/^Documento carregado/i.test(content)){requestAnimationFrame(()=>speakText(content));}}
  return bubble;
}
function speakText(text){startReadingFrom(text);}

function restoreHistory(){
  try{const saved=JSON.parse(localStorage.getItem(HISTORY_KEY)||"[]");if(Array.isArray(saved)){state.messages=saved.slice(-80);for(const m of state.messages)addMessage(m.role,m.content,false,m.timestamp||null);}}catch(_){}
  if(!state.messages.length)addMessage("assistant","Olá! Sou o Alfredo. Posso abrir PDFs, extrair textos, localizar trechos de um documento, ajudar você a estudar e ler em voz alta. Escolha uma opção para começar.",false);
}
function clearHistory(){
  if(!window.confirm("Apagar todas as conversas e o histórico salvo neste aparelho?"))return;
  state.messages=[];
  try{localStorage.removeItem(HISTORY_KEY);}catch(_){}
  $("messages").innerHTML="";
  addMessage("assistant","Histórico apagado. Vamos começar uma nova conversa.",false);
}
$("clearHistoryBtn").addEventListener("click",clearHistory);

function setMode(mode){
  state.mode=mode;document.body.dataset.mode=mode;
  const labels={assistant:"💬 Conversa",teacher:"🎓 Professor",reading:"📖 Leitor"};
  const current=$("currentModeButton");
  if(current)current.innerHTML=labels[mode]+" <span aria-hidden=\"true\">▾</span>";
  document.querySelectorAll(".mode").forEach(b=>b.classList.toggle("active",b.dataset.mode===mode));
  const options=$("modeOptions");if(options)options.classList.add("hidden");
  if(current)current.setAttribute("aria-expanded","false");
  $("hint").textContent=({assistant:"Conversa: pergunte sobre o documento aberto ou pesquise um assunto na web.",teacher:"Professor: abra um PDF ou cole um texto. Peça um resumo, explicação ou exercício sobre o material.",reading:"Leitura: abra um PDF ou cole um texto. Alfredo lê o conteúdo em voz alta."})[mode];
}
if($("currentModeButton"))$("currentModeButton").addEventListener("click",()=>{const options=$("modeOptions"),open=options.classList.toggle("hidden")===false;$("currentModeButton").setAttribute("aria-expanded",String(open));});
document.querySelectorAll(".mode[data-mode]").forEach(b=>b.addEventListener("click",()=>setMode(b.dataset.mode)));
window.alfredoSetMode=setMode;

function showDocument(name,text,isPdf=false){
  state.documentText=text;state.readingText=text;
  document.body.classList.toggle("pdf-loaded",Boolean(isPdf));
  $("documentName").textContent=name;
  $("documentInfo").textContent=text.length.toLocaleString("pt-BR")+" caracteres extraídos. Processamento local no navegador.";
  $("documentPanel").classList.remove("hidden");$("reader").classList.remove("hidden");
  $("readerText").textContent=text.slice(0,50000);
  $("pageInfo").textContent=text.length>50000?"Prévia dos primeiros 50 mil caracteres":"Texto extraído";
  addMessage("assistant","Documento carregado! Agora posso localizar partes do texto, montar um resumo inicial, responder com trechos encontrados e ajudar com perguntas de estudo. Para ouvir, use “Ler em voz alta”.");
}
window.alfredoLoadText=(text,name="Texto editado")=>showDocument(name,text);
function normalize(s){return s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9\s]/g," ");}
function findRelevant(query){
  const text=state.documentText;if(!text)return [];
  const words=[...new Set(normalize(query).split(/\s+/).filter(w=>w.length>2&&!["qual","quais","como","para","sobre","uma","uns","das","dos","que","com","isso","esse","esta","pode","ser","tem"].includes(w)))];
  if(!words.length)return [];
  const chunks=text.split(/(?=\[Página \d+\])/i).flatMap(p=>p.match(/[\s\S]{1,1000}/g)||[]);
  return chunks.map((chunk,index)=>({chunk,index,score:words.reduce((n,w)=>n+(normalize(chunk).includes(w)?1:0),0)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,4);
}
function summarizeDocument(){
  const fullText=String(state.documentText||"").replace(/\r/g,"").trim();
  if(!fullText)return "Nenhum conteúdo foi carregado para resumir.";

  // Divide o documento inteiro em blocos menores, sem descartar o final.
  // O processamento é local e funciona também sem servidor.
  const paragraphs=fullText.split(/\n+/).map(line=>line.trim()).filter(Boolean);
  const blocks=[];
  let current="",currentPage="";
  const maxBlock=5200;
  for(const paragraph of paragraphs){
    const pageMatch=paragraph.match(/^\[Página\s+(\d+)\]/i);
    if(pageMatch)currentPage="Página "+pageMatch[1];
    let remaining=paragraph;
    while(remaining.length){
      const room=maxBlock-current.length;
      if(room<=0){blocks.push({text:current,page:currentPage});current="";continue;}
      const piece=remaining.slice(0,room);
      current+=(current?"\n":"")+piece;
      remaining=remaining.slice(piece.length);
      if(current.length>=maxBlock){blocks.push({text:current,page:currentPage});current="";}
    }
    if(current.length>maxBlock*0.72){blocks.push({text:current,page:currentPage});current="";}
  }
  if(current.trim())blocks.push({text:current,page:currentPage});
  if(!blocks.length)return fullText.slice(0,2500);

  const stop=new Set(("a o as os um uma uns umas de da do das dos em no na nos nas por para com sem sob sobre entre e ou mas que se sua seu suas seus ao aos à às é ser foi são era foram como mais menos muito muita muitos muitas também já não sim isso esse essa estes estas aquele aquela onde quando qual quais quem porque portanto assim até após antes durante cada todo toda todos todas pode podem deve devem ter tem há".split(/\s+/)));
  function sentencesOf(value){
    return (value.match(/[^.!?]+[.!?]+[\]})"']*|[^.!?]+$/g)||[value]).map(x=>x.trim()).filter(x=>x.length>35);
  }
  function rankSentences(value){
    const sentences=sentencesOf(value);
    if(!sentences.length)return [];
    const freq=Object.create(null);
    for(const sentence of sentences){
      const words=sentence.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").match(/[a-z0-9]{3,}/g)||[];
      for(const word of words)if(!stop.has(word))freq[word]=(freq[word]||0)+1;
    }
    const scored=sentences.map((sentence,index)=>{
      const words=sentence.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g,"").match(/[a-z0-9]{3,}/g)||[];
      const useful=words.filter(word=>!stop.has(word));
      const score=useful.reduce((sum,word)=>sum+1/Math.sqrt(freq[word]||1),0)/(Math.sqrt(Math.max(1,words.length)));
      return {sentence,index,score:score*(index===0?1.12:1)};
    });
    const wanted=Math.min(4,Math.max(2,Math.ceil(sentences.length*0.22)));
    return scored.sort((a,b)=>b.score-a.score).slice(0,wanted).sort((a,b)=>a.index-b.index).map(x=>x.sentence);
  }

  const summaries=blocks.map((block,index)=>{
    const lines=block.text.split(/\n+/).map(x=>x.trim()).filter(Boolean);
    const heading=lines.find(line=>line.length<100&&(/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9 .:_-]{5,}$/.test(line)||/^\d+(\.\d+)*\s+/.test(line)));
    const keySentences=rankSentences(block.text);
    const label=block.page||("Parte "+(index+1));
    const headingText=heading?" — "+heading.replace(/^\[Página\s+\d+\]\s*/i,""):"";
    return "### "+label+headingText+"\n"+(keySentences.length?keySentences.map(sentence=>"• "+sentence).join("\n"):"• "+block.text.slice(0,500));
  });
  const header="RESUMO GERAL DO DOCUMENTO\nConteúdo percorrido: "+fullText.length.toLocaleString("pt-BR")+" caracteres • "+blocks.length+" partes analisadas.\n\n";
  return header+summaries.join("\n\n");
}
function answerFromDocument(question){
  const hits=findRelevant(question);
  if(!hits.length)return "Não encontrei no texto carregado um trecho claramente relacionado a essa pergunta. Tente usar outras palavras ou termos que apareçam no documento. Também posso mostrar um resumo inicial.";
  return "Encontrei estes trechos no documento que podem ajudar. Confira o contexto original:\n\n"+hits.map((h,i)=>"Trecho "+(i+1)+":\n"+h.chunk.trim()).join("\n\n---\n\n");
}
async function sendMessage(text){
  const content=text.trim();if(!content)return;
  addMessage("user",content);$("messageInput").value="";
  const lower=normalize(content);
  if(state.mode==="teacher"){
    if(!state.documentText){addMessage("assistant","No modo Professor, abra um PDF ou cole um texto. Depois posso resumir, explicar e fazer perguntas.");return;}
    if(state.professorQuestion && /^(proxima pergunta|outra pergunta|pergunta seguinte)$/.test(lower)){state.professorQuestion=null;}
    else if(state.professorQuestion){const expected=normalize(state.professorQuestion);const words=normalize(content).split(/[\s]+/).filter(w=>w.length>3);const hits=words.filter(w=>expected.includes(w));state.professorQuestion=null;addMessage("assistant",hits.length>2?"Boa resposta! Você identificou ideias do texto. Tente explicar também por que são importantes. Escreva próxima pergunta para continuar.":"Vamos melhorar sua resposta. Volte ao trecho e explique a ideia central com suas palavras. Você pode escrever explicar para rever o conteúdo.");return;}
    if(/resumo|resumir|resuma|síntese|pontos? fortes?|pontos? principais|ideias? centrais|analis(e|ar|a)/i.test(content)){addMessage("assistant","RESUMO E ANÁLISE DO MATERIAL\n\n"+summarizeDocument()+"\n\nPONTOS IMPORTANTES\nOs trechos selecionados acima são os que mais concentram termos e ideias recorrentes no documento. Confira cada ponto no contexto original e peça que eu explique qualquer parte.");return;}
    if(/pergunta|perguntas|quiz|exercício|próxima/i.test(content)){const ps=state.documentText.split(/\n+/).map(x=>x.trim()).filter(x=>x.length>90);if(!ps.length){addMessage("assistant","Não encontrei texto suficiente para criar uma pergunta.");return;}const part=ps[state.quiz++%ps.length];state.professorQuestion=part;addMessage("assistant","Pergunta: qual é a ideia mais importante deste trecho? Explique com suas palavras.\n\nTrecho para estudar:\n"+part.slice(0,1200));return;}
    const hits=findRelevant(content);const source=hits.length?hits.map(x=>x.chunk.trim()).join("\n\n"):summarizeDocument();addMessage("assistant","Vamos estudar por partes.\n\nIdeia principal:\n"+source.slice(0,1800)+"\n\nExplicação simples: observe os conceitos centrais e como eles se relacionam. Se uma palavra ou parte ficou difícil, pergunte sobre ela.\n\nPara praticar, escreva: próxima pergunta.");return;
  }
  if(state.mode==="reading"){
    if(state.readingText){addMessage("assistant","Você está no modo Leitura. Use “Ler em voz alta” para ouvir o texto. Para localizar informações, mude para Conversar.");}
    else addMessage("assistant","Abra um PDF ou cole um texto para começar a leitura.");
    return;
  }
  if(/^(https?:\/\/)/i.test(content)){window.open(content,"_blank","noopener");addMessage("assistant","Abri o endereço em outra aba. Se quiser que eu examine o conteúdo, copie o texto da página e cole aqui.");return;}
  if(state.documentText){
    if(/\b(resumo|resumir|resuma|sintese|sintetize|pontos? fortes?|pontos? principais|ideias? centrais|analisar|analise)\b/.test(lower)){addMessage("assistant","RESUMO E PRINCIPAIS PONTOS\n\n"+summarizeDocument());return;}
    if(/\b(quiz|exercicio|exercicios|questoes|perguntas|estudar|estudo)\b/.test(lower)){
      const hits=findRelevant("conceito objetivo definição importância processo");const base=hits.length?hits[0].chunk:state.documentText.slice(0,900);
      addMessage("assistant","Vamos estudar com o documento aberto. Leia este trecho:\n\n"+base+"\n\nPergunta: explique com suas palavras qual é a ideia principal desse trecho. Escreva sua resposta e eu ajudo a comparar com o texto.");return;
    }
    addMessage("assistant",answerFromDocument(content));return;
  }
  addMessage("assistant","Vou pesquisar esse assunto para começarmos...");
  try{const url="https://pt.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch="+encodeURIComponent(content)+"&gsrlimit=3&prop=extracts&exintro=1&explaintext=1&exchars=1000&format=json&origin=*";const response=await fetch(url);if(!response.ok)throw new Error("falha");const data=await response.json();const pages=Object.values(data.query?.pages||{});if(!pages.length)throw new Error("sem resultados");addMessage("assistant","Encontrei estas referências na Wikipédia:\n\n"+pages.map(p=>p.title+"\n"+(p.extract||"Resumo indisponível.")+"\nFonte: https://pt.wikipedia.org/wiki/"+encodeURIComponent(p.title.replace(/ /g,"_"))).join("\n\n---\n\n")+"\n\nPode perguntar sobre esses pontos e continuamos a conversa. A pesquisa integrada desta versão consulta a Wikipédia; ainda não interpreta toda a web como uma IA generativa.");}catch(e){addMessage("assistant","Não consegui acessar a pesquisa agora. Verifique a conexão com a internet e tente novamente. A pesquisa integrada consulta a Wikipédia em português.");}
}
$("composer").addEventListener("submit",e=>{e.preventDefault();sendMessage($("messageInput").value);});
$("messageInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("composer").requestSubmit();}});

window.alfredoOpenPdfFile=async selectedFile=>{
  if(!selectedFile)return false;
  if(!window.pdfjsLib){addMessage("assistant","O leitor de PDF não carregou. Verifique a conexão com a internet e tente novamente.");return false;}
  try{
    addMessage("assistant","Abrindo "+selectedFile.name+" e extraindo o texto. Aguarde…");
    const pdf=await pdfjsLib.getDocument({data:await selectedFile.arrayBuffer()}).promise;const pages=[];
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i);const content=await page.getTextContent();let pageText=content.items.map(x=>x.str).join(" ").trim();
      if(!pageText&&window.Tesseract){
        addMessage("assistant","A página "+i+" parece digitalizada. Tentando reconhecer o texto por OCR…");
        const viewport=page.getViewport({scale:1.25}),canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
        const result=await Tesseract.recognize(canvas,"por");pageText=result.data.text||"[Não foi possível reconhecer esta página.]";
        canvas.width=canvas.height=1;
      }else if(!pageText)pageText="[Página sem texto selecionável. Use OCR nas ferramentas de documentos.]";
      pages.push("\n[Página "+i+"]\n"+pageText);
    }
    showDocument(selectedFile.name,pages.join("\n"),true);
    return true;
  }catch(error){console.error(error);addMessage("assistant","Não consegui abrir este PDF. Verifique se não está protegido por senha ou danificado e tente novamente.");return false;}
};
// O anexo universal é tratado por universal-file.js em todos os modos.
window.alfredoSummarizeDocument=()=>{
  if(!state.documentText){addMessage("assistant","Primeiro anexe um PDF ou documento com texto para resumir.");return;}
  setMode("teacher");
  addMessage("assistant",summarizeDocument());
};
$("removeDocument").addEventListener("click",()=>{state.documentText="";state.readingText="";document.body.classList.remove("pdf-loaded");try{localStorage.removeItem("alfredo-last-document-is-pdf");}catch(_){}$("documentPanel").classList.add("hidden");$("reader").classList.add("hidden");stopReading();});
$("pasteTextBtn").addEventListener("click",()=>$("textDialog").showModal());
$("copyDocumentText")?.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(state.documentText||"");addMessage("assistant","Texto do PDF copiado para a área de transferência.");}catch(_){addMessage("assistant","Não foi possível copiar automaticamente. Selecione o texto e use a opção Copiar do aparelho.");}});
$("loadText").addEventListener("click",e=>{const text=$("pastedText").value.trim();if(!text){e.preventDefault();return;}showDocument("Texto colado",text);$("pastedText").value="";});
$("webSearchBtn").addEventListener("click",()=>{
  const q=$("messageInput").value.trim();
  if(!q){addMessage("assistant","Digite o assunto na caixa de mensagem e toque em Pesquisar na web.");$("messageInput").focus();return;}
  if(state.mode!=="assistant")setMode("assistant");
  sendMessage(q);
});

// Leitura em blocos: melhora a estabilidade em documentos longos no celular.
let speechQueue=[],speechIndex=0,speechPaused=false;
let screenWakeLock=null,readingActive=false,wakeLockNoticeShown=false;
async function requestScreenWakeLock(){
  if(!readingActive||document.visibilityState!=="visible")return;
  if(!("wakeLock" in navigator)){
    if(!wakeLockNoticeShown){addMessage("assistant","Este navegador não oferece bloqueio de tela pelo Alfredo. Para a tela não apagar, ajuste temporariamente o bloqueio automático nas configurações do celular.");wakeLockNoticeShown=true;}
    return;
  }
  try{
    if(screenWakeLock&&!screenWakeLock.released)return;
    screenWakeLock=await navigator.wakeLock.request("screen");
    screenWakeLock.addEventListener("release",()=>{screenWakeLock=null;});
  }catch(error){
    screenWakeLock=null;
    if(!wakeLockNoticeShown){addMessage("assistant","Não consegui manter a tela acesa. Verifique a economia de bateria ou o bloqueio automático do celular.");wakeLockNoticeShown=true;}
  }
}
async function releaseScreenWakeLock(){
  const lock=screenWakeLock;screenWakeLock=null;
  if(lock&&!lock.released){try{await lock.release();}catch(_){}}
}
function updateMediaPlayback(state){
  try{if("mediaSession"in navigator)navigator.mediaSession.playbackState=state;}catch(_){}
}
function setupMediaControls(){
  if(!("mediaSession"in navigator))return;
  try{
    navigator.mediaSession.metadata=new MediaMetadata({title:"Alfredo — leitura em voz alta",artist:"Leitor de documentos",album:"Alfredo"});
    navigator.mediaSession.setActionHandler("play",()=>{speechPaused=false;if("speechSynthesis"in window)speechSynthesis.resume();updateMediaPlayback("playing");});
    navigator.mediaSession.setActionHandler("pause",()=>{speechPaused=true;if("speechSynthesis"in window)speechSynthesis.pause();updateMediaPlayback("paused");});
    navigator.mediaSession.setActionHandler("stop",()=>stopReading());
  }catch(_){}
}
function speakNext(){
  if(speechPaused||speechIndex>=speechQueue.length){if(speechIndex>=speechQueue.length){readingActive=false;updateMediaPlayback("none");releaseScreenWakeLock();}return;}
  const u=new SpeechSynthesisUtterance(speechQueue[speechIndex++]);
  u.lang="pt-BR";u.rate=Number($("speedSelect").value||1);
  const voices=speechSynthesis.getVoices();
  const voice=voices.find(v=>v.lang.toLowerCase()==="pt-br")||voices.find(v=>v.lang.toLowerCase().startsWith("pt"));
  if(voice)u.voice=voice;
  u.onstart=()=>updateMediaPlayback("playing");
  u.onend=()=>{if(!speechPaused)speakNext();};
  u.onerror=()=>{if(!speechPaused&&speechIndex<speechQueue.length)speakNext();else updateMediaPlayback("none");};
  speechSynthesis.speak(u);
}
function startReadingFrom(text){
 if(!("speechSynthesis"in window)){addMessage("assistant","A leitura em voz alta não está disponível neste navegador.");return;}
 const source=String(text??"").replace(/\r\n?/g,"\n").trim();
 if(!source){addMessage("assistant","Não encontrei texto para ler neste documento. Verifique se o PDF permite selecionar e copiar o texto.");return;}
 speechSynthesis.cancel();
 speechQueue=[];
 const sentences=source.match(/[^.!?\n]+[.!?\n]*/g)||[source];let chunk="";for(const sentence of sentences){const part=sentence.trim();if(!part)continue;if((chunk+" "+part).trim().length>260&&chunk){speechQueue.push(chunk.trim());chunk=part;}else chunk+=(chunk?" ":"")+part;}if(chunk.trim())speechQueue.push(chunk.trim());
 speechIndex=0;speechPaused=false;readingActive=true;wakeLockNoticeShown=false;requestScreenWakeLock();setupMediaControls();
 // Aguarda as vozes do navegador quando ainda não foram carregadas.
 const voices=speechSynthesis.getVoices();
 if(voices.length){speakNext();}else{let started=false;const begin=()=>{if(started)return;started=true;speechSynthesis.removeEventListener("voiceschanged",begin);speakNext();};speechSynthesis.addEventListener("voiceschanged",begin);setTimeout(begin,1200);}
}
function stopReading(){
 if("speechSynthesis"in window)speechSynthesis.cancel();
 speechQueue=[];speechIndex=0;speechPaused=false;readingActive=false;releaseScreenWakeLock();updateMediaPlayback("none");
}
$("readButton").addEventListener("click",()=>{
  if(!state.readingText){addMessage("assistant","Primeiro abra um PDF ou cole um texto.");return;}
  startReadingFrom(state.readingText);
});
$("pauseButton").addEventListener("click",()=>{
  if(!("speechSynthesis"in window))return;
  if(speechPaused||speechSynthesis.paused){speechPaused=false;speechSynthesis.resume();requestScreenWakeLock();updateMediaPlayback("playing");$("pauseButton").textContent="Ⅱ Pausar";}
  else if(speechSynthesis.speaking){speechPaused=true;speechSynthesis.pause();releaseScreenWakeLock();updateMediaPlayback("paused");$("pauseButton").textContent="▶ Continuar";}
});
$("stopButton").addEventListener("click",stopReading);
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"&&readingActive&&!speechPaused)requestScreenWakeLock();
  if(document.visibilityState==="visible"&&speechPaused===false&&"speechSynthesis"in window&&speechSynthesis.paused){
    speechSynthesis.resume();updateMediaPlayback("playing");
  }
  if(document.visibilityState!=="visible"&&screenWakeLock)releaseScreenWakeLock();
});
setupMediaControls();
setInterval(()=>{if(document.visibilityState==="visible"&&speechPaused===false&&"speechSynthesis"in window&&speechSynthesis.speaking&&speechSynthesis.paused){speechSynthesis.resume();}},4000);
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
if(Recognition){const recognition=new Recognition();recognition.lang="pt-BR";recognition.interimResults=false;recognition.onresult=e=>{$("messageInput").value=e.results[0][0].transcript;$("composer").requestSubmit();};recognition.onerror=e=>{const messages={"not-allowed":"Permita o microfone nas configurações do navegador.","audio-capture":"Não encontrei um microfone disponível.","no-speech":"Não detectei fala. Tente novamente.","network":"O reconhecimento de voz precisa de internet neste navegador."};addMessage("assistant",messages[e.error]||"O microfone foi interrompido. Você pode digitar ou usar o ditado do teclado.");$("micButton").classList.remove("listening");};recognition.onend=()=>$("micButton").classList.remove("listening");$("micButton").addEventListener("click",()=>{$("micButton").classList.add("listening");try{recognition.start();}catch(_){$("micButton").classList.remove("listening");addMessage("assistant","O microfone já está em uso. Aguarde e tente novamente.");}});}
else $("micButton").addEventListener("click",()=>{addMessage("assistant","Este navegador não oferece reconhecimento de voz integrado ao site. No iPhone e iPad, toque no campo de mensagem e use o microfone do teclado (Ditado). No Windows ou Android, você também pode usar o ditado do teclado ou do sistema.");$("messageInput").focus();});
$("statusText").textContent="Modo independente • dados locais";document.querySelector(".status").classList.add("online");
restoreHistory();setMode("reading");
  // Segurança: não recuperar automaticamente arquivos de sessões anteriores.
  // Remove dados legados que podiam reabrir escada.pdf e consumir a memória local.
  try{localStorage.removeItem("alfredo-last-document-text");localStorage.removeItem("alfredo-last-document-name");localStorage.removeItem("alfredo-last-document-is-pdf");localStorage.removeItem("alfredo-editor-draft");}catch(_){}
  state.documentText="";state.readingText="";$("documentPanel").classList.add("hidden");$("reader").classList.add("hidden");document.body.classList.remove("pdf-loaded");
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).then(reg=>reg.update()).catch(()=>{}));



// ===== Leitura iniciada ao tocar em qualquer parágrafo =====
function makeReaderSelectable(){
 const oldShow=showDocument;
 showDocument=function(docName,docText,isPdf=false){
   oldShow(docName,docText,isPdf);
   const target=$("readerText");target.innerHTML="";
   let offset=0;
   String(docText).split(/\n+/).forEach(raw=>{
     const value=raw.trim();if(!value){offset+=raw.length+1;return;}
     const p=document.createElement("p");p.className="reader-paragraph";p.textContent=value;p.dataset.start=String(offset+raw.indexOf(value));
     p.title="Toque aqui para começar a leitura deste ponto";
     p.addEventListener("click",()=>{const start=Number(p.dataset.start);startReadingFrom(String(state.readingText).slice(start));document.querySelectorAll(".reader-paragraph").forEach(x=>x.classList.remove("reading-start"));p.classList.add("reading-start");});
     target.append(p);offset+=raw.length+1;
   });
 };
}
makeReaderSelectable();
