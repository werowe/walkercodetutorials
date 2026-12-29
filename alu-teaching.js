"use strict";

const OPS = ["ADD", "XOR", "AND", "OR"];
const INPUTS = ["A1", "A0", "B1", "B0", "Q1", "Q0"];
const PALETTE = {
  "+5 V": "#e24043", "Ground": "#161b26", "Operand": "#087b91",
  "Selector": "#3660df", "Decoder": "#008147", "Adder / data": "#bf5707",
  "Mux term": "#ac2d78", "ADD carry": "#8f30c8", "Carry": "#8f30c8"
};

function gateValue(op, args) {
  const [a, b, cin] = args;
  switch (op) {
    case "XOR": return a ^ b;
    case "AND": return a & b;
    case "OR": return a | b;
    case "NOT": return 1 - a;
    case "SUM": return a ^ b ^ cin;
    case "CARRY": return (a & b) | ((a ^ b) & cin);
    case "MUX": return args[2 + 2 * a + b];
    default: throw new Error("Unknown gate " + op);
  }
}

function layers(gates, inputs=INPUTS) {
  const depth = Object.fromEntries([...inputs,"GND","VCC"].map(key => [key, 0]));
  const stages = [];
  for (const g of gates) {
    if (g.args.some(name => !(name in depth))) throw new Error("Missing driver for " + g.output);
    const level = Math.max(...g.args.map(name => depth[name])) + 1;
    depth[g.output] = level;
    (stages[level-1] ??= []).push(g);
  }
  return stages;
}

function simulate(spec, switches) {
  const values = {GND:0, VCC:1, ...switches};
  for (const level of layers(spec.gates, Object.keys(switches))) {
    for (const g of level) values[g.output] = gateValue(g.op,g.args.map(key => values[key]));
  }
  return values;
}

function family(net, web) {
  if (net === "VCC") return "+5 V";
  if (net === "GND") return "Ground";
  if (/^[AB][01]$/.test(net)) return "Operand";
  if (/^[QqS]/.test(net)) return "Selector";
  if (web && /^C[12]/.test(net)) return "Carry";
  if (!web && /^D[0-3]$/.test(net)) return "Decoder";
  if (/^c2/.test(net)) return "ADD carry";
  if (/^[LH]/.test(net)) return "Mux term";
  return "Adder / data";
}

function rounded(points, radius=9) {
  const distinct = points.filter((p,i) => i===0 || p[0]!==points[i-1][0] || p[1]!==points[i-1][1]);
  let d = "M" + distinct[0].join(" ");
  for(let i=1;i<distinct.length-1;i++){
    const [a,b,c]=distinct.slice(i-1,i+2);
    const da=Math.hypot(a[0]-b[0],a[1]-b[1]), dc=Math.hypot(c[0]-b[0],c[1]-b[1]);
    const r=Math.min(radius,da/2,dc/2);
    const near=(p,l)=>[b[0]+(p[0]-b[0])*r/l,b[1]+(p[1]-b[1])*r/l].map(x=>+x.toFixed(2)).join(" ");
    d += " L"+near(a,da)+" Q"+b.join(" ")+" "+near(c,dc);
  }
  return d+" L"+distinct.at(-1).join(" ");
}

if (typeof module !== "undefined" && module.exports) module.exports={simulate,layers,rounded};

if (typeof document !== "undefined") {
  const mode=document.body.dataset.mode, spec=globalThis.ALU_DATA[mode], web=mode==="wokwi";
  const $=id=>document.getElementById(id);
  const svg=$("circuit");
  const xCol=col=>135+(col-1)*16.35;
  const boardY=web?{bb:237}:{A:194,B:634};
  const ops=web?["ADD","SUB","AND","XOR"]:OPS;
  const inputs=web?["A1","A0","B1","B0","S1","S0"]:INPUTS;
  const carry=web?"C2":"c2",carryLabel=web?"C2 · arithmetic carry":"c2 · ADD carry";
  const rowY={a:-63,b:-48,c:-33,d:-18,e:-3,f:25,g:40,h:55,i:70,j:85};
  const railY={"t+":-113,"t-":-95,"b+":123,"b-":105,tp:-113,tn:-95,bp:123,bn:105};
  const loc=new Map([["Supply:+",[44,104]],["Supply:-",[44,134]],
    ["power:VCC",[44,104]],["ground:GND",[44,134]]]);
  const ledGlyphs=new Map();
  let selected="";
  let switches = {...(spec.defaults || {A1:1,A0:1,B1:0,B0:1,Q1:0,Q0:0})};
  let values=simulate(spec,switches);
  let pending=[],timer=null,stepMode=false;
  const stages=layers(spec.gates,inputs);
  const wireNodes=[];

  function shape(tag,attrs={},parent=svg){
    const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    parent.append(node);return node;
  }
  function text(x,y,value,attrs={},parent){
    const n=shape("text",{x,y,fill:"#162739","font-size":13,...attrs},parent);n.textContent=value;return n;
  }
  function boardRect(x,y,w,h,fill,group=svg,extra={}){
    return shape("rect",{x,y,width:w,height:h,rx:9,fill,...extra},group);
  }
  function referenceSocket(ref){
    const [board,port]=ref.split(":");
    if(!boardY[board]) throw new Error("Unknown port: "+ref);
    if(web){
      const pin=port.match(/^(\d+)[tb]\.([a-j])$/);
      if(pin) return [xCol(+pin[1]),boardY[board]+rowY[pin[2]]];
      const rail=port.match(/^([tb][pn])\.(\d+)$/);
      if(rail) return [railX(+rail[2]),boardY[board]+railY[rail[1]]];
    }else{
      const pin=port.match(/^([a-j])(\d+)$/);
      if(pin) return [xCol(+pin[2]),boardY[board]+rowY[pin[1]]];
      const rail=port.match(/^([tb][+-])(\d+)$/);
      if(rail) return [xCol(+rail[2]),boardY[board]+railY[rail[1]]];
    }
    throw new Error("Invalid socket: "+ref);
  }
  function railX(i){return 137+(i-1)*20.55+(i>25?19:0);}
  function point(name){return loc.get(name) || referenceSocket(name);}
  function pinFor(n){return n===7?"GND":n===14?"VCC":"P"+n;}

  function drawBoard(b) {
    const y=boardY[b], white="#edf2f5";
    boardRect(110,y-129,1066,270,white,svg,{stroke:"#b1c2cd","stroke-width":2});
    boardRect(120,y+6,1044,10,"#adbeca");
    text(120,y-141,web?"FOUR-CHIP ALU":b==="A"?"BOARD A  ·  CALCULATION":"BOARD B  ·  SELECTION",{fill:"#dff3fa","font-size":16,"font-weight":750});
    for(const [row,offset] of Object.entries(rowY)) {
      text(119,y+offset+3,row,{"text-anchor":"middle","font-size":9});
      for(let i=1;i<=63;i++) shape("rect",{x:xCol(i)-2.5,y:y+offset-2.5,width:5,height:5,rx:1,fill:"#677f8d"});
    }
    for(let i=1;i<=63;i++) text(xCol(i),y-73,i,{"text-anchor":"middle","font-size":7.6,fill:"#3a5368"});
    const rails=web?["tp","tn","bn","bp"]:["t+","t-","b-","b+"];
    for(const r of rails){
      const yy=y+railY[r], high=r.endsWith("+")||r.endsWith("p");
      const color=high?"#d93447":"#3f5ccb";
      text(122,yy+4,high?"+":"−",{fill:color,"font-weight":800});
      const split=web?25:31, total=web?50:63, x=web?railX:xCol;
      for(const [a,c] of [[1,split],[split+1,total]]){
        shape("line",{x1:x(a),x2:x(c),y1:yy+6,y2:yy+6,stroke:color,"stroke-width":2});
        for(let i=a;i<=c;i++)shape("circle",{cx:x(i),cy:yy,r:2.4,fill:"#68808f"});
      }
    }
  }

  if(web) drawBoard("bb");
  else {drawBoard("A");drawBoard("B");}
  const wiresLayer=shape("g");
  const hardware=shape("g");
  const junctions=shape("g",{"pointer-events":"none"});
  boardRect(14,86,66,65,"#265070",hardware,{stroke:"#7595a9"});
  text(23,110,"+5 V",{fill:"#ff9a97","font-weight":700},hardware);
  text(23,137,"GND",{fill:"#eaf3fb"},hardware);

  if(web){
    const y=boardY.bb;
    for(const part of spec.parts){
      const x=135+(part.left-12)*16.35/9.6, name=part.id;
      if(part.type.startsWith("chip-")){
        const label=part.type.slice(5).toUpperCase();
        const count=["74HC283","74HC153"].includes(label)?16:14;
        const half=count/2, width=(half-1)*16.35+9;
        boardRect(x-4,y+1,width,20,"#202d3b",hardware,{rx:4});
        text(x+width/2-4,y+15,name+" · "+label,{fill:"#f1f8fb","text-anchor":"middle","font-size":10},hardware);
        for(let pin=1;pin<=count;pin++){
          const bottom=pin<=half, xp=x+(bottom?pin-1:count-pin)*16.35;
          loc.set(name+":"+(count===14?pinFor(pin):"P"+pin),[xp,y+(bottom?21:1)]);
        }
      }
      if(part.type==="wokwi-slide-switch"){
        for(let pin=1;pin<=3;pin++) loc.set(name+":"+pin,[x+(pin-1)*16.35,57]);
        boardRect(x-5,41,43,16,"#32617b",hardware,{rx:4});
        text(x+16,36,name,{"text-anchor":"middle",fill:"#dff3fa"},hardware);
      }
      if(part.type==="wokwi-led"){
        const [cx,cy]=[x,428];
        loc.set(name+":A",[cx-7,cy-7]);loc.set(name+":C",[cx+7,cy-7]);
        ledGlyphs.set(name,shape("circle",{cx,cy,r:8,fill:"#566577",stroke:"#273b4d","stroke-width":1.8},hardware));
        text(cx,450,name,{"text-anchor":"middle",fill:"#dff3fa"},hardware);
      }
      if(part.type==="wokwi-resistor"){
        loc.set(name+":1",[x-13,396]);loc.set(name+":2",[x+13,396]);
        boardRect(x-13,391,26,10,"#e2af77",hardware,{rx:2,stroke:"#67482f"});
      }
    }
  }

  for(const [name,chip] of Object.entries(spec.chips??{})){
    const x=xCol(chip.column), y=boardY[chip.board];
    const bodyWidth=106;
    boardRect(x-4,y+1,bodyWidth,20,"#202d3b",hardware,{rx:4});
    shape("path",{d:`M${x-4} ${y+6} q 11 5 0 10`,fill:"none",stroke:"#91aabd","stroke-width":2},hardware);
    text(x+49,y+15,name+" · "+chip.part,{fill:"#f1f8fb","text-anchor":"middle","font-size":10,"font-weight":650},hardware);
    for(let p=1;p<=14;p++){
      const column=chip.column+(p<=7?p-1:14-p);
      const yy=y+(p<=7?25:-3), xp=xCol(column);
      const at=[xp,yy];
      if(web) loc.set(name+":"+pinFor(p),[xp,y+(p<=7?21:1)]);
      shape("line",{x1:xp,x2:xp,y1:y+(p<=7?20:1),y2:yy,stroke:"#364452","stroke-width":2},hardware);
      shape("circle",{cx:xp,cy:yy,r:2.7,fill:"#526675"},hardware);
    }
  }

  for(const part of spec.components??[]){
    const ports=part.ports.map(ref=>{
      const [b,h]=ref.split(":");const row=h[0],col=Number(h.slice(1));
      return [xCol(col),boardY[b]+rowY[row]];
    });
    const [a,b]=ports;
    if(part.kind==="switch"){
      const [x,y]=b;
      const labelY=y-11;
      if(web) ports.forEach(([px,py],i)=>loc.set(part.name+":"+(i+1),[px,py-5]));
      boardRect(x-15,y-7,30,11,"#32617b",hardware,{rx:3});
      text(x,labelY,part.name,{"text-anchor":"middle","font-size":10,"font-weight":800},hardware);
    }
    if(part.kind==="resistor"){
      const cx=(a[0]+b[0])/2, cy=(a[1]+b[1])/2;
      if(web){loc.set("R_"+part.name.split(" ")[0]+":1",a);loc.set("R_"+part.name.split(" ")[0]+":2",b);}
      shape("line",{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke:"#6e5136","stroke-width":2},hardware);
      const g=shape("g",{transform:`translate(${cx} ${cy}) rotate(${Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI})`},hardware);
      boardRect(-7,-3.6,14,7.2,"#e2af77",g,{rx:2,stroke:"#67482f"});
      for(const x of [-4,0,4])shape("line",{x1:x,x2:x,y1:-3,y2:3,stroke:"#8d3e2d"},g);
    }
    if(part.kind==="led"){
      if(web){loc.set(part.name+":A",a);loc.set(part.name+":C",b);}
      const cx=(a[0]+b[0])/2,cy=(a[1]+b[1])/2-6;
      shape("path",{d:`M${a.join(" ")} L${cx} ${cy} L${b.join(" ")}`,fill:"none",stroke:"#465764"},hardware);
      ledGlyphs.set(part.name,shape("circle",{cx,cy,r:6,fill:"#566577",stroke:"#273b4d","stroke-width":1.8},hardware));
      text(cx,cy-10,part.name,{"text-anchor":"middle","font-size":10,"font-weight":800},hardware);
    }
    if(part.kind==="capacitor"&&!web){
      shape("path",{d:`M${a.join(" ")} L${a[0]-9} ${a[1]} L${b[0]-9} ${b[1]} L${b.join(" ")}`,fill:"none",stroke:"#768594","stroke-width":1.5},hardware);
      shape("circle",{cx:a[0]-9,cy:a[1],r:4.5,fill:"#ce8e28"},hardware);
    }
  }

  const inter = new Map(spec.exact_interboard.map((row,index)=>[row[0],index]));
  function route(w,i,a,b){
    const boardA=w.start.split(":")[0], boardB=w.end.split(":")[0];
    if(boardA==="A"&&boardB==="B"){
      const y=375+(inter.get(w.net)??(w.net==="VCC"?9:10))*9;
      return rounded([a,[a[0],y],[b[0],y],b]);
    }
    if(web && !["A","B"].includes(boardA) && boardA!=="power" && boardA!=="ground"){
      return rounded([a,[a[0],b[1]],b],3);
    }
    const lane=i%9, direction=i%2 ? 1 : -1;
    if(Math.abs(a[0]-b[0])<2){
      const x=a[0]+direction*(7+lane*2);
      return rounded([a,[x,a[1]],[x,b[1]],b],5);
    }
    const y=Math.round((a[1]+b[1])/2)+direction*(7+2.6*lane);
    return rounded([a,[a[0],y],[b[0],y],b]);
  }

  spec.wires.forEach((w,i)=>{
    const a=point(w.start),b=point(w.end);
    if(a[0]===b[0]&&a[1]===b[1])return; // Virtual component leads on coincident terminals remain listed.
    const color=PALETTE[family(w.net,web)], d=route(w,i,a,b);
    const g=shape("g",{class:"wire","data-state":0},wiresLayer);
    shape("path",{d,class:"wire-outline"},g);
    shape("path",{d,class:"wire-line",stroke:color},g);
    const hit=shape("path",{d,class:"wire-hit"},g);
    const title=shape("title",{},hit);
    title.textContent=`${w.net} · ${w.id} · ${w.start} → ${w.end}`;
    hit.addEventListener("click",()=>focus(w.net,w.id));
    const contacts=[a,b].map(([cx,cy])=>shape("circle",{cx,cy,r:2.7,fill:color,stroke:"#eef4f7","stroke-width":.6,opacity:.6},junctions));
    wireNodes.push({w,g,d,contacts});
  });

  for(const [label,color] of Object.entries(PALETTE)){
    if(!spec.wires.some(w=>family(w.net,web)===label))continue;
    const n=document.createElement("span"), c=document.createElement("i");
    c.style.setProperty("--swatch",color);n.append(c,document.createTextNode(label));$("legend").append(n);
  }
  const names=[...new Set(spec.wires.map(w=>w.net))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  names.forEach(value=>{$("focus").add(new Option(value==="VCC"?"+5 V":value,value));});
  $("focus").addEventListener("change",e=>focus(e.target.value));
  $("reset").addEventListener("click",()=>focus(""));
  const controls={};
  inputs.forEach(name=>{
    const button=document.createElement("button"), value=document.createElement("strong");
    button.className="switch";button.type="button";button.append(name,value);
    button.addEventListener("click",()=>setInputs({...switches,[name]:1-switches[name]},name));
    $("switches").append(button);controls[name]={button,value};
  });
  const displays={};
  for (const label of ["Operation","Y1 Y0",carryLabel]){
    const out=document.createElement("output"), strong=document.createElement("strong");
    out.append(label+"  ",strong);$("outputs").append(out);displays[label]=strong;
  }

  function focus(name,focusedWire=""){
    selected=name;
    $("focus").value=name;
    $("reset").disabled=!name;
    highlight();
    const area=$("details");area.replaceChildren();
    if(!name)return;
    const h=document.createElement("strong");
    h.textContent=`${name==="VCC"?"+5 V":name} · ${logic(name)}`;
    const list=document.createElement("ul");
    for(const w of spec.wires.filter(w=>w.net===name)){
      const row=document.createElement("li");
      row.textContent=`${w.id}: ${w.from_ref} [${w.start}] → ${w.to_ref} [${w.end}]`;
      if(w.id===focusedWire)row.style.fontWeight="bold";
      list.append(row);
    }
    const driver=spec.gates.find(g=>g.output===name);
    area.append(h);
    if(driver){
      const equation=document.createElement("p");
      const [a,b,c,...data]=driver.args;
      const expression={
        NOT:"NOT "+a,
        SUM:[a,b,c].join(" XOR "),
        CARRY:`carry of ${a} + ${b} + ${c}`,
        MUX:`MUX(${[c,...data].join(", ")}), selected by ${a} ${b}`
      }[driver.op]??driver.args.join(" "+driver.op+" ");
      equation.textContent=`${driver.pin} drives ${name} = ${expression}.`;
      area.append(equation);
    }
    area.append(list);
  }
  function logic(net){
    if(net in values)return values[net]?"HIGH (1)":"LOW (0)";
    if(net.endsWith("_anode"))return logic(net.replace("_anode",""));
    return "Passive connection";
  }
  function highlight(){
    for(const {w,g,contacts} of wireNodes){
      g.classList.toggle("dim",!!selected&&w.net!==selected);
      g.classList.toggle("selected",!!selected&&w.net===selected);
      g.dataset.state=logic(w.net)==="HIGH (1)"?"1":"0";
      contacts.forEach(dot=>dot.style.opacity=selected?(w.net===selected?"1":".15"):".65");
    }
    if(selected&&$("details").firstChild)
      $("details").firstChild.textContent=`${selected==="VCC"?"+5 V":selected} · ${logic(selected)}`;
  }

  function paint(changed=[]){
    highlight();
    for(const [name,{button,value}] of Object.entries(controls)){
      value.textContent=switches[name];
      button.setAttribute("aria-pressed",!!switches[name]);
      button.setAttribute("aria-label",name+" "+switches[name]);
    }
    const q=2*switches[inputs[4]]+switches[inputs[5]];
    displays.Operation.textContent=ops[q];
    displays["Y1 Y0"].textContent=`${values.Y1}${values.Y0}`;
    displays[carryLabel].textContent=values[carry];
    for(const [led,glyph] of ledGlyphs)glyph.setAttribute("fill",values[led]?(led===carry?"#ffe05c":"#55f9bb"):"#566577");
    const transitions = new Set(changed);
    for(const {w,g,d} of wireNodes){
      g.querySelector(".pulse")?.remove();
      if(transitions.has(w.net)||transitions.has(w.net.replace("_anode",""))) {
        const pin=w.id.match(/^(U[1-9])_P(\d+)$/);
        const reverse=web && pin && spec.chips[pin[1]].pins[pin[2]].direction==="in";
        shape("path",{d,class:reverse?"pulse reverse":"pulse",
          stroke:logic(w.net)==="HIGH (1)"?"#fff0a4":"#9cc8ff"},g);
      }
    }
  }

  function syncButtons(){ $("next").disabled=!pending.length; $("follow").setAttribute("aria-pressed",stepMode); }
  function advance(){
    clearTimeout(timer);
    if(!pending.length)return;
    const {index,level}=pending.shift();
    const changes=[];
    for(const g of level){
      const value=gateValue(g.op,g.args.map(key=>values[key]));
      if(values[g.output]!==value)changes.push(g.output);
      values[g.output]=value;
    }
    paint(changes);
    $("phase").textContent=changes.length?`Layer ${index}: `+changes.map(n=>`${n} → ${values[n]}`).join(", "):`Layer ${index}: no change`;
    syncButtons();
    if(pending.length&&!stepMode)timer=setTimeout(advance,390);
    if(!pending.length && !stepMode)timer=setTimeout(()=>{paint();$("phase").textContent="Outputs settled";},500);
  }
  function setInputs(next,label){
    clearTimeout(timer);
    const changed=inputs.filter(key=>next[key]!==switches[key]);
    switches=next;
    Object.assign(values,switches);
    pending=stages.map((level,i)=>({level,index:i+1}));
    paint(changed);
    $("phase").textContent=label==="Load 3 + 1"?"Loaded 3 + 1":`${label} → ${switches[label]}`;
    syncButtons();
    if(!stepMode)timer=setTimeout(advance,390);
  }
  $("demo").addEventListener("click",()=>setInputs({A1:1,A0:1,B1:0,B0:1,[inputs[4]]:0,[inputs[5]]:0},"Load 3 + 1"));
  $("follow").addEventListener("click",()=>{
    stepMode=!stepMode;
    clearTimeout(timer);
    if(!stepMode&&pending.length)timer=setTimeout(advance,90);
    syncButtons();
  });
  $("next").addEventListener("click",advance);
  paint();syncButtons();
}
