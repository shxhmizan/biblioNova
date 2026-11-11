(() => {
  const features = [
    {label:"Corpus",x:110,y:112,path:"M130 240 C130 180 88 166 110 112",description:"Begin with the literature you want to understand."},
    {label:"Themes",x:390,y:82,path:"M130 240 C145 124 298 150 390 82",description:"Explore semantic themes across the literature."},
    {label:"Mapping",x:530,y:143,path:"M130 240 C210 126 412 220 530 143",description:"See how research concepts connect to one another."},
    {label:"Gaps",x:525,y:345,path:"M130 240 C198 354 410 282 525 345",description:"Investigate candidate gaps supported by your corpus."},
    {label:"Report",x:350,y:386,path:"M130 240 C115 354 302 322 350 386",description:"Shape the findings into a report you can review and edit."},
    {label:"Citations",x:110,y:352,path:"M130 240 C80 282 142 294 110 352",description:"Understand publication patterns and citation impact."},
  ];
  const stage = document.getElementById("discovery");
  const artwork = stage.querySelector(".artwork");
  const svgNS = "http://www.w3.org/2000/svg";
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let selected = -1, hovered = -1, pulse = 0, frame = 0;
  const paths = [], nodes = [];
  features.forEach((feature,index) => {
    const path = document.createElementNS(svgNS,"path");
    path.setAttribute("d",feature.path);path.setAttribute("class","connection");path.setAttribute("pathLength","1");
    document.getElementById("connection-paths").append(path);paths.push(path);
    const node=document.createElement("span");node.className="node";node.setAttribute("aria-hidden","true");
    node.style.left=feature.x/6.4+"%";node.style.top=feature.y/4.8+"%";node.style.animationDelay=.65+index*.09+"s";
    const dot=document.createElement("span");dot.className="nodeDot";node.append(dot,document.createTextNode(feature.label));
    stage.append(node);nodes.push(node);
  });
  function highlight() { paths.forEach((path,index)=>{const active=index===selected||index===hovered;path.dataset.active=String(active);nodes[index].dataset.active=String(active);}); }
  function sendPulse() {
    const rings=document.getElementById("pulse-rings");rings.replaceChildren();
    for(let index=0;index<3;index++) { const circle=document.createElementNS(svgNS,"circle");circle.setAttribute("cx","130");circle.setAttribute("cy","240");circle.setAttribute("r","24");circle.style.animationDelay=index*.16+"s";rings.append(circle); }
  }
  function resetTilt() { cancelAnimationFrame(frame);for(const [name,value] of [["--tilt-x","0deg"],["--tilt-y","0deg"],["--shift-x","0px"],["--shift-y","0px"],["--light-x","50%"],["--light-y","50%"]])stage.style.setProperty(name,value); }
  function updateCaption() {
    stage.dataset.selected=selected;
    document.getElementById("focus-number").textContent=selected<0?"✦":"0"+(selected+1);
    document.getElementById("focus-title").textContent=selected<0?"Research, connected.":features[selected].label+", connected.";
    document.getElementById("focus-description").textContent=selected<0?"A small interaction. A new perspective.":features[selected].description;
  }
  function discover(direction=1) { selected=selected<0?(direction>0?0:features.length-1):(selected+direction+features.length)%features.length;stage.dataset.pulse=++pulse;highlight();updateCaption();sendPulse(); }
  stage.addEventListener("click",()=>discover());
  stage.addEventListener("keydown",event=>{if(event.key==="ArrowRight"||event.key==="ArrowLeft"){event.preventDefault();discover(event.key==="ArrowRight"?1:-1);}else if(event.key==="Escape"){selected=hovered=-1;highlight();updateCaption();resetTilt();}});
  stage.addEventListener("pointermove",event=>{
    if(event.pointerType==="touch")return;
    const box=stage.getBoundingClientRect(),x=Math.max(0,Math.min(1,(event.clientX-box.left)/box.width)),y=Math.max(0,Math.min(1,(event.clientY-box.top)/box.height));
    const nearest=features.map((feature,index)=>({index,distance:Math.hypot(x*640-feature.x,y*480-feature.y)})).sort((a,b)=>a.distance-b.distance)[0];
    hovered=nearest.distance<82?nearest.index:-1;highlight();
    if(preference.matches)return;
    cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{stage.style.setProperty("--tilt-x",(.5-y)*8+"deg");stage.style.setProperty("--tilt-y",(x-.5)*8+"deg");stage.style.setProperty("--shift-x",(x-.5)*14+"px");stage.style.setProperty("--shift-y",(y-.5)*14+"px");stage.style.setProperty("--light-x",x*100+"%");stage.style.setProperty("--light-y",y*100+"%");});
  });
  for(const event of ["pointerleave","pointercancel","blur"])stage.addEventListener(event,()=>{hovered=-1;highlight();resetTilt();});
  preference.addEventListener("change",()=>{if(preference.matches)resetTilt();});
  const image=artwork.querySelector("img");
  function ready(){stage.dataset.ready="true";artwork.dataset.reveal="true";sendPulse();}
  if(image.complete&&image.naturalWidth)ready();else image.addEventListener("load",ready,{once:true});
})();
