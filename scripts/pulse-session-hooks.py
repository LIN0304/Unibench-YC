"""Small, checked integration seams in the immutable Pulse reference."""

from html import escape
import json
import re


def transform(html: str) -> str:
    def replace(old: str, new: str) -> None:
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(f"Pulse integration anchor changed: {old[:90]}")
        html = html.replace(old, new)

    # The site theme is applied before first paint, so a light-theme reader never
    # sees a dark frame. The integration layer owns every colour after that.
    replace(
        '<meta name="theme-color" content="#111612">',
        '<meta name="theme-color" content="#0b0d12">'
        "<script>try{document.documentElement.dataset.theme=localStorage.getItem('unibench-theme-v2')==='light'?'light':'dark'}"
        "catch(e){document.documentElement.dataset.theme='dark'}</script>",
    )
    # Canvas ink and label type follow the site's design tokens when the
    # integration layer provides them; the reference palette is the fallback.
    replace(
        "const paper=state.tone==='paper',rgb=paper?'45,70,48':'181,208,153',fg=paper?'39,59,43':'227,235,214',missing=paper?'155,82,53':'216,148,111';",
        "const paper=state.tone==='paper',pulseInk=globalThis.__PULSE_INK__?.(paper),rgb=pulseInk?.mark||(paper?'45,70,48':'181,208,153'),fg=pulseInk?.fg||(paper?'39,59,43':'227,235,214'),missing=pulseInk?.missing||(paper?'155,82,53':'216,148,111');",
    )
    replace(
        "const paper=s.tone==='paper',rgb=paper?'44,69,61':'192,213,173',white=paper?'21,34,32':'237,237,223',amber=paper?'152,86,40':'230,168,111';",
        "const paper=s.tone==='paper',pulseInk=globalThis.__PULSE_INK__?.(paper),rgb=pulseInk?.line||(paper?'44,69,61':'192,213,173'),white=pulseInk?.fg||(paper?'21,34,32':'237,237,223'),amber=pulseInk?.mark||(paper?'152,86,40':'230,168,111');",
    )
    replace(
        "ctx.font=`${size}px 'SFMono-Regular',Consolas,monospace`",
        "ctx.font=`${size}px ${globalThis.__PULSE_INK__?.()?.font||\"'SFMono-Regular',Consolas,monospace\"}`",
    )

    replace(
        "const registry=validateRegistry(raw),byName=new Map(index.data.models.map(m=>[m.name.toLowerCase(),m]));",
        "const registry=validateRegistry(raw);",
    )
    replace(
        "const snap=index.maps.models.get(m.modelId)||index.maps.models.get(m.id)||byName.get(m.name.toLowerCase())||null;\n  const observations=snap?index.data.observations.filter(o=>o.modelId===snap.id):[];",
        "const ids=(m.scoreModelIds||[]).filter(id=>index.maps.models.has(id)),snap=index.maps.models.get(ids[0])||null;\n  const observations=index.data.observations.filter(o=>ids.includes(o.modelId));",
    )
    # These fields were not recovered in the reviewed registry; absence is not a publisher claim.
    html = html.replace("'Not published'", "'Not recorded'")
    html = html.replace("esc(m.releaseDate)", "esc(m.releaseDate||'Date unconfirmed')")
    html = html.replace("esc(m.releaseDate.slice(5))", "esc(m.releaseDate?m.releaseDate.slice(5):'—')")
    html = html.replace("FRONTIER REGISTRY / VERIFIED ${esc(frontier.asOf)}", "FRONTIER REGISTRY / UPDATED ${esc(frontier.asOf)}")
    html = html.replace("['Model/API id','modelId']", "['Registry identity','modelId']")
    replace(
        "const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));",
        """[['Field','Not a score. A system.'],['Origins','Everything starts somewhere.'],['Absence','Read between the numbers.'],['Context','Look closer. Then decide.'],['Compare','Beyond the leaderboard.'],['Lineage','A number is not enough.'],['Workflow','Intention into action.'],['Scenario','Change the assumptions. See the consequences.']].forEach(([short,title],i)=>Object.assign(CHAPTERS[i],{short,title}));
const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));""",
    )
    replace("Number(n).toFixed(n<1?2:0)", "new Intl.NumberFormat('en',{maximumFractionDigits:6}).format(n)")
    replace("a=s/17*Math.PI*2", "a=s/index.data.sources.length*Math.PI*2")
    replace("x=.045+s*.055+col*.0043", "x=.045+s*(.88/Math.max(1,index.data.sources.length-1))+col*.0043")
    replace("for(let k=0;k<17;k++){let a=k*Math.PI*2/17", "for(let k=0;k<index.data.sources.length;k++){let a=k*Math.PI*2/index.data.sources.length")
    replace("r.total/369*100", "r.total/Math.max(1,...reports.map(r=>r.total))*100")
    replace("button,a,select,input,textarea,h1,h2,p,table", "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects")
    replace("button,a,select,input,textarea,h1,h2,p,dialog,table", "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,dialog,table,.policy-panel,.scenario-output,.scan-selects")
    # Keep the kinetic reveal, but never replace meaningful headings with random glyphs.
    replace("if(reveal<1&&g!==' '){const threshold=(i/h.chars.length)*.55+.2;if(reveal<threshold)g=':/+*<>[]{}01_'[(i*7+Math.floor(reveal*16))%12];}", "")
    replace("ASCII decoding, split-letter motion, word highlights.", "Letter reveals, split-letter motion, word highlights.")
    replace(
        "if(restored.cell!==state.cell||restored.report!==state.report||restored.act!==state.act){state={...state,...restored};state.metric=current()?.benchmarkId||null;refresh();go(restored.act,0,false);}",
        "if(X.encode({...state,...restored})!==X.encode(state)){state={...state,...restored};state.metric=current()?.benchmarkId||null;layouts=X.makeLayouts(index,state.lens);refresh();go(restored.act,0,false);}",
    )
    replace(
        "function renderFrontierChrome(){const ordered=[...frontier.models].sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate));",
        "function renderFrontierChrome(){const all=[...frontier.models].sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate)),ordered=all.slice(0,8);const selected=all.find(m=>m.id===frontierSelected);if(selected&&!ordered.includes(selected))ordered[ordered.length-1]=selected;",
    )

    replace(
        "return {refresh,tick,toolHTML,afterTool,pulse,resize:()=>semantic.resize()",
        """function exportSession(){return {scanA,scanB,pairedMetric,scanner,snapshotA,frontierSelected,frontierA,frontierB,enabled,strength,layerState:{...layerState}};}
 function restoreSession(saved){if(!saved||typeof saved!=='object')return;
  const valid=id=>index.maps.observations.has(id)?id:null;
  const release=id=>frontier.models.some(m=>m.id===id);
  scanA=valid(saved.scanA);scanB=valid(saved.scanB);
  pairedMetric=index.maps.benchmarks.has(saved.pairedMetric)?saved.pairedMetric:null;
  scanner=saved.scanner===true;
  if(release(saved.frontierSelected))frontierSelected=saved.frontierSelected;
  if(release(saved.frontierA))frontierA=saved.frontierA;
  if(release(saved.frontierB))frontierB=saved.frontierB;
  enabled=saved.enabled!==false;strength=Number.isFinite(saved.strength)?Math.min(1,Math.max(0,saved.strength)):.72;
  for(const key of Object.keys(layerState))if(typeof saved.layerState?.[key]==='boolean')layerState[key]=saved.layerState[key];
  const base=saved.snapshotA;snapshotA=null;
  if(base&&index.maps.sources.has(base.report)&&index.maps.benchmarks.has(base.metric)){
   const r=L.evaluatePolicy(index,base.report,base.metric,L.sanitizePolicy(base.policy));
   snapshotA={report:r.report,metric:r.metric,baseCalls:r.baseCalls,maxUSD:r.maxUSD,policy:r.policy};
  }
  const s=api.getState();lastCell=s.cell;lastReport=s.report;lastKey='';
  $('#protocol-inline').hidden=!scanner;$('#matrix').hidden=scanner;
  $('#lab-show-scanner').setAttribute('aria-pressed',String(scanner));
  $('#lab-show-matrix').setAttribute('aria-pressed',String(!scanner));
  refresh();api.invalidate();
 }
 function updatePricing(rows){if(!Array.isArray(rows))return;
  for(const m of frontier.models){const price=rows.find(p=>p.modelId===(m.pricing?.modelId||m.scoreModelIds?.[0]||m.id));if(!price)continue;
   m.pricing=price;m.pricingVerifiedAt=price.verifiedAt;m.pricingSourceUrl=price.sourceUrl;m.pricingConditions=price.conditions;m.pricingTiers=price.tiers;
   const usd=price.priceStatus==='verified'&&price.currency==='USD';
   m.inputUSDPerMTok=usd&&Number.isFinite(price.input)?price.input:null;
   m.outputUSDPerMTok=usd&&Number.isFinite(price.output)?price.output:null;
  }
  if(document.querySelector('#tool-dialog')?.open&&document.querySelector('#tool-content .frontier-title'))api.renderTool();
 }
 return {exportSession,restoreSession,updatePricing,refresh,tick,toolHTML,afterTool,pulse,resize:()=>semantic.resize()""",
    )
    replace(
        "window.__CONTINUUM__={index,getState:",
        """function exportSession(){return {schema:1,hash:X.encode(state),display:{chart:state.chart,sort:state.sort,kind:state.kind,isolate:state.isolate,intensity:state.intensity,motion:state.motion,textMotion:state.textMotion,read:state.read,window:state.window,originView:state.originView},lab:lab?.exportSession()};}
function restoreSession(saved){if(!saved||saved.schema!==1)return;
 const d=saved.display||{};
 if(['bars','spectrum','distribution'].includes(d.chart))state.chart=d.chart;
 if(['all','numeric','missing'].includes(d.kind))state.kind=d.kind;
 if(['columns','landscape'].includes(d.originView))state.originView=d.originView;
 for(const k of ['sort','isolate','motion','textMotion','read'])if(typeof d[k]==='boolean')state[k]=d[k];
 if(Number.isFinite(d.intensity))state.intensity=Math.max(0,Math.min(1,d.intensity));
 if(Number.isInteger(d.window))state.window=Math.max(0,Math.min(metrics().length-1,d.window));
 document.body.classList.toggle('read-mode',state.read);
 panels.forEach((p,i)=>{p.inert=!state.read&&i!==state.act;p.setAttribute('aria-hidden',String(p.inert));if(state.read)p.style.opacity='1';});
 $$('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===state.kind)));
 $$('[data-chart]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.chart===state.chart)));
 refresh();lab?.restoreSession(saved.lab);measure();go(state.act,0,false);invalidate();
}
window.__CONTINUUM__={exportSession,restoreSession,index,getState:""",
    )
    replace("window.__LAB__={stats:()=>lab.stats(),", "window.__LAB__={updatePricing:rows=>lab.updatePricing(rows),stats:()=>lab.stats(),")
    # Old companion pages cannot resolve added observations. Use the current ledger.
    start = "function legacyLinks(){"
    end = "\nfunction selectCell("
    a, b = html.index(start), html.index(end, html.index(start))
    html = html[:a] + """function legacyLinks(){const p=new URLSearchParams({view:'models',observation:state.cell||'',scoreSource:state.report});$('#legacy-link').href='/dashboard?view=continuum'+X.encode(state);$('#legacy-link').target='_top';$('#legacy-link').textContent='Open dashboard ↗';$('#theatre-link').href='/dashboard?'+p;$('#theatre-link').target='_top';$('#theatre-link').textContent='Exact evidence ↗';}
""".rstrip() + html[b:]

    # Seams for the per-area modules (/continuum/pulse/). S1-S7 behave exactly
    # as before until a module opts in through the kit; S8-S9 hold every
    # readiness signal until the page is complete (upgrade spec §2.4 and §2.7).
    # S1: text surfaces that modules lay over the field never pick a canvas mark.
    replace(
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects",
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects,.pj-surface",
    )
    replace(
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,dialog,table,.policy-panel,.scenario-output,.scan-selects",
        "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,dialog,table,.policy-panel,.scenario-output,.scan-selects,.pj-surface",
    )
    # S2: a module may ink each cell (markFor) and draw missing cells hollow.
    replace(
        "ctx.fillStyle=`rgba(${p.missing?missing:rgb},${p.a*.82})`;if(ascii){ctx.fillText(p.missing?'?':'+',p.x,p.y);}else{ctx.fillRect(p.x-p.r,p.y-p.r,p.r*2,p.r*2);",
        "const cellInk=p.missing?missing:(pulseInk?.markFor?.(p.id)||rgb);ctx.fillStyle=`rgba(${cellInk},${p.a*.82})`;if(ascii){ctx.fillText(p.missing?'?':'+',p.x,p.y);}else if(p.missing&&pulseInk?.hollow){ctx.strokeStyle=`rgba(${cellInk},${Math.min(1,p.a*.95)})`;ctx.lineWidth=1;ctx.strokeRect(p.x-p.r+.5,p.y-p.r+.5,Math.max(1,p.r*2-1),Math.max(1,p.r*2-1));}else{ctx.fillRect(p.x-p.r,p.y-p.r,p.r*2,p.r*2);",
    )
    # S3: the selection's crosshair takes the cursor ink once a module sets it.
    replace(
        "for(const p of points)if((p.selected||p.hover)&&p.a>.04){ctx.strokeStyle=`rgba(${fg},.9)`",
        "for(const p of points)if((p.selected||p.hover)&&p.a>.04){ctx.strokeStyle=`rgba(${p.selected&&pulseInk?.cursor||fg},.9)`",
    )
    # S4: canvas labels are not drawn under a module's quiet zones.
    replace(
        "function text(s,x,y,rgb,alpha=.4,size=10,align='left'){",
        "function text(s,x,y,rgb,alpha=.4,size=10,align='left'){if(globalThis.__PULSE_INK__?.()?.quiet?.(x,y))return;",
    )
    # S5: with the morph on, Origins' view switch morphs like a lens change, and
    # a scroll keeps the running morph: only its live target moves.
    replace(
        "if(b.dataset.originView){state.originView=b.dataset.originView;renderLandscape();invalidate();return;}",
        "if(b.dataset.originView){if(globalThis.__PULSE_MORPH__?.()&&latestLayout&&!reduced())lensTransition={frame:latestLayout,time:performance.now()};state.originView=b.dataset.originView;renderLandscape();invalidate();return;}",
    )
    replace(
        "window.addEventListener('scroll',()=>{lensTransition=null;invalidate();},{passive:true});",
        "window.addEventListener('scroll',()=>{if(!globalThis.__PULSE_MORPH__?.())lensTransition=null;invalidate();},{passive:true});",
    )
    # S6: the chapter handoff's travel (70 px) can be set by the motion module.
    replace(
        "panel.style.transform=`translateY(${(i===act?-q*70:i===act+1?(1-q)*70:0)*amp}px)`",
        "panel.style.transform=`translateY(${(i===act?-q:i===act+1?(1-q):0)*(globalThis.__PULSE_TRAVEL__??70)*amp}px)`",
    )
    # S7: a module may start the field's morph from a frame of its own.
    replace(
        "getFrame:()=>latestLayout,",
        "getFrame:()=>latestLayout,morphFrom:f=>{if(Array.isArray(f)&&f.length===index.data.observations.length&&latestLayout&&!reduced()){lensTransition={frame:f,time:performance.now()};invalidate();return true;}return false;},",
    )
    # S8: a successful start is recorded as pjInit; data-ready waits for the
    # load event, when integration.js and every module have run.
    replace(
        "startType(initial);document.body.dataset.ready='true';}catch(e){",
        "startType(initial);document.body.dataset.pjInit='true';}catch(e){",
    )
    # S9: the readiness gate. Before the story's markup is parsed, the body
    # takes its final classes and the dashboard's motion switch, and stays
    # hidden (pulse/11-boot.css) until the page is complete. If integration.js
    # never finishes, the gate lifts one task after load, and after 4 s at most.
    # H1 (core motion, spec §4.3) extends it: when motion is allowed, pj-boot
    # also holds the story and the field (pulse/90-motion.css) for the landing,
    # which pulse/motion.js lifts. The chrome is never held by it. Without the
    # loader (integration.js failed) it goes with the gate at load; the 4 s
    # fail-safe removes it whatever happens. A reader who acts while the page
    # is still held (a wheel, a key, a press) is noted in data-pj-moved, even
    # before the motion module runs, so the story is then shown without the
    # landing.
    replace(
        "<body>",
        """<body><script>(()=>{const b=document.body,d=document.documentElement;
window.__PULSE_ENTRY__=location.hash;
b.classList.add('pulse-enhanced','cinematic','scene-architecture','pj-pending');
try{const h=parent!==window?parent.document.documentElement:null;
 if(h?h.dataset.motion==='reduced':localStorage.getItem('unibench-motion')==='reduced')d.dataset.motion='reduced';
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&d.dataset.motion!=='reduced')b.classList.add('pj-boot');}catch(e){}
for(const t of['pointerdown','keydown','wheel','touchstart'])addEventListener(t,e=>{if(e.isTrusted&&b.classList.contains('pj-boot'))b.dataset.pjMoved='';},{capture:true,passive:true});
const lift=()=>b.classList.remove('pj-pending');
addEventListener('load',()=>setTimeout(()=>{lift();
 if(b.dataset.pjModules!=='ready')b.classList.remove('pj-boot');
 if(b.dataset.pjInit==='true'&&!b.dataset.ready){b.dataset.ready='true';
  if(parent!==window)parent.postMessage({type:'unibench:pulse-ready'},location.origin);}}),{once:true});
setTimeout(()=>{lift();b.classList.remove('pj-boot');},4000);})();</script>""",
    )

    # Core motion hooks (spec §4.3, §4.7 and §7; owner: core-motion).
    # H1b: a seeded morph is also the frame the story reports at once, so the
    # landing's first painted field and __CONTINUUM__.getFrame() agree: both
    # are the marks leaving the "2,022" numeral, never the settled field. A
    # seed may name the time it must be complete by (`by`): it then starts on
    # the first frame the story draws, so that frame is always its first,
    # however late it comes, and still ends on time.
    replace("morphFrom:f=>{if(", "morphFrom:(f,by)=>{if(")
    replace(
        "lensTransition={frame:f,time:performance.now()};invalidate();return true;",
        "lensTransition={frame:f,time:by?null:performance.now(),by};latestLayout=f;invalidate();return true;",
    )
    # H13: the field's one morph verb (lens, Origins view, landing gather)
    # takes 600 ms instead of 850, inside the dashboard's settle budget, on
    # the clock it was started with (performance.now), so a frame that runs
    # late never shows the morph behind where it should be.
    replace(
        "if(lensTransition){const t=reduced()?1:X.ease(X.clamp((now-lensTransition.time)/850));",
        "if(lensTransition){const lensNow=performance.now();if(lensTransition.time===null){lensTransition.time=lensNow;"
        "lensTransition.span=Math.max(1,Math.min(600,lensTransition.by-lensNow));}"
        "const t=reduced()?1:X.ease(X.clamp((lensNow-lensTransition.time)/(lensTransition.span||600)));",
    )
    # H14: with motion off the pointer's easing is off too. The parallax it
    # feeds is already off; the story still eased the pointer frame by frame
    # after every move, so a page at rest kept asking for frames.
    # H16 (spec open question 4, V11): the easing runs on time, not on frames.
    # The story moved the pointer 15% of the way per frame and kept drawing
    # until it arrived, so a slow device drew the whole field about 35 times
    # after every pointer move, however long each frame took: on this runner
    # the main thread stayed busy for 1.2 s after a pointer crossed the page
    # (0.1 s with the pointer at rest). Now each frame moves it as far as 15%
    # per 60th of a second would over the time the frame covers, so at 60 fps
    # nothing changes and a slower device settles as soon, in fewer frames. A
    # frame woken from rest counts as one 60th (pointerFrame is the time of a
    # frame that asked for the next one, else 0).
    replace("let pointer={x:0,y:0},targetPointer={x:0,y:0},", "let pointer={x:0,y:0},targetPointer={x:0,y:0},pointerFrame=0,")
    replace(
        "const dp=Math.hypot(targetPointer.x-pointer.x,targetPointer.y-pointer.y);pointer={x:X.lerp(pointer.x,targetPointer.x,.15),y:X.lerp(pointer.y,targetPointer.y,.15)};",
        "const dp=Math.hypot(targetPointer.x-pointer.x,targetPointer.y-pointer.y),"
        "follow=reduced()?1:1-Math.pow(.85,X.clamp((pointerFrame?now-pointerFrame:16.667)/16.667,0,15));"
        "pointer={x:X.lerp(pointer.x,targetPointer.x,follow),y:X.lerp(pointer.y,targetPointer.y,follow)};",
    )
    replace(
        "pointer});if(textPending||dp>.002||lensTransition||semanticPending)invalidate();",
        "pointer});pointerFrame=textPending||dp>.002||lensTransition||semanticPending?now:0;if(pointerFrame)invalidate();",
    )
    # H15: a kinetic heading is named from its lines, not from its rendered
    # text. The story names it at start-up, while the readiness gate still
    # hides the page, and hidden text renders as nothing (innerText was "").
    replace(
        "if(!head.hasAttribute('aria-label'))head.setAttribute('aria-label',head.innerText.replace(/\\n/g,' '));",
        "if(!head.hasAttribute('aria-label'))head.setAttribute('aria-label',[...head.querySelectorAll('[data-kinetic]')].map(line=>line.dataset.kinetic).join(' '));",
    )
    # H11: Absence draws its two unit fields at the same pitch and depth, so
    # each field's area is its count (1,664 against 358). The missing field
    # used a 15×14 px pitch against the numeric field's 16×7 px, which made
    # it look 1.7× bigger than it is. Both fields now start on the same row.
    replace(
        "x=.69+(k%22)*.0105;y=.56+Math.floor(k/22)*.015;z=.06;",
        "x=.69+(k%22)*.011;y=.54+Math.floor(k/22)*.008;z=0;",
    )
    # H12: the no-script source index is written from the snapshot, so it
    # names every report and its cells (the reference listed 17 reports and
    # 1,812 cells, before the 18th report was captured).
    snapshot = json.loads(
        re.search(r'<script type="application/json" id="snapshot-data">(.*?)</script>', html, re.DOTALL).group(1)
    )
    cells = {}
    for row in snapshot["observations"]:
        cells[row["sourceId"]] = cells.get(row["sourceId"], 0) + 1
    items = "".join(
        f"<li>{escape(source['name'], quote=False)}: {cells.get(source['id'], 0):,} original "
        f"{'cell' if cells.get(source['id'], 0) == 1 else 'cells'}.</li>"
        for source in snapshot["sources"]
    )
    start, end = "<h2>Original source index</h2><ul>", "</ul></div></noscript>"
    replace(html[html.index(start):html.index(end) + len(end)], f"{start}{items}{end}")
    return html
