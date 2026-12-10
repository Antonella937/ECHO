// Kindroid World port: unchanged ground projection, enhanced procedural materials.
// Material IDs: 0 general, 1 grass, 2 water, 3 paving, 4 glass, 5 emission,
// 6 general structure, 7 shore foam, 8 roof tiles, 9 asphalt, 10 masonry,
// 11 stucco/concrete, 12 foliage, 13 window frames.
export const cityProject=(x,y,z=0)=>[500+(x-y)*4.2,102+(x+y)*2.15-z];
// Landmark dimensions also determine the marker's roof anchor. Ground coordinates stay unchanged.
function namedBuilding(p){
 const kind=p.kind||"generic",modern=p.world==="seoul"&&["office","hotel","shopping","hospital"].includes(kind),apartment=kind==="home"&&p.architecture==="apartment";
 const form=modern?"glass-tower":kind==="home"?(apartment?"residence":"house"):["recording","rehearsal","club","airport","train","bus"].includes(kind)?"industrial":["gallery","museum","university","hospital","arena","shopping","office","hotel","venue","theater"].includes(kind)?"civic":"shop";
 return {form,w:modern?7.2:form==="civic"?8:form==="industrial"?7:5,d:modern?6.2:form==="civic"?7:5,h:modern?kind==="office"?24:kind==="shopping"?10:18:form==="house"?3.2:form==="residence"?(p.world==="seoul"?15:7):form==="industrial"?4.2:form==="civic"?5.4:3.4};
}
export function cityPlaceAnchor(p,raster=false){
 const k=p.kind||"generic",b=namedBuilding(p);
 const open=["park","waterfront","marina","lookout","bridge","metro"].includes(k);
 let elevation=open?0:k==="arena"?4:k==="airport"||k==="train"?4.3:k==="club"||k==="venue"||k==="theater"||k==="theatre"?5:b.h+(b.form==="glass-tower"?7:b.form==="house"?2.5:2);
 if(raster&&!open){elevation=k==="arena"?33/6:k==="airport"?4:k==="club"?5:p.world==="seoul"&&b.form==="glass-tower"?(b.h*6+27)/6:b.form==="residence"?48/6:b.form==="house"?38/6:42/6;}
 return cityProject(p.x,p.y,elevation*6+8);
}
// Shared banks for both renderers. The fictional river divides the creative
// north bank from the residential south bank; only the two road bridges cross.
export const baRiverY=x=>75+1.35*Math.sin(x*.045);
export const baBridges=[31,74];
const el=(tag,_text,cls)=>{const n=document.createElement(tag);n.className=cls;return n;};
let worldGL=null;
export function world3DScene(world,light,places){
 const scene=[],forms=new Set(),landmarks=new Set(),night=light==="night",sunset=light==="evening",seoul=world==="seoul";let buildings=0;
 const rand=(a,b=0,c=0)=>{const n=Math.sin(a*127.1+b*311.7+c*74.7+(seoul?271:17))*43758.5453;return n-Math.floor(n);};
 const rgb=h=>[parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255];
 const mul=(c,f)=>c.map(v=>Math.min(1,v*f));
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const sub=(a,b)=>a.map((v,i)=>v-b[i]),norm=a=>{const d=Math.hypot(...a)||1;return a.map(v=>v/d);};
 const vertex=(p,n,c,m)=>scene.push(...p,...n,...c,m);
 const tri=(a,b,c,col,m=0,normals=null)=>{const n=norm(cross(sub(b,a),sub(c,a)));vertex(a,normals?.[0]||n,col,m);vertex(b,normals?.[1]||n,col,m);vertex(c,normals?.[2]||n,col,m);};
 const quad=(a,b,c,d,col,m=0)=>{tri(a,b,c,col,m);tri(a,c,d,col,m);};
 const floor=(x,y,w,d,z,col,m=0)=>quad([x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z],col,m);
 const box=(x,y,z,w,d,h,col,m=0)=>{const a=[x,y,z],b=[x+w,y,z],c=[x+w,y+d,z],e=[x,y+d,z],A=[x,y,z+h],B=[x+w,y,z+h],C=[x+w,y+d,z+h],E=[x,y+d,z+h];quad(A,B,C,E,mul(col,1.08),m);quad(a,b,B,A,col,m);quad(b,c,C,B,col,m);quad(c,e,E,C,col,m);quad(e,a,A,E,col,m);};
 const strip=(points,width,z,col,m=0)=>{for(let i=1;i<points.length;i++){const [x,y]=points[i-1],[a,b]=points[i],l=Math.hypot(a-x,b-y)||1,nx=-(b-y)*width/2/l,ny=(a-x)*width/2/l;quad([x+nx,y+ny,z],[x-nx,y-ny,z],[a-nx,b-ny,z],[a+nx,b+ny,z],col,m);}};
 const sphere=(x,y,z,rx,ry,rz,col,m=12)=>{const p=(u,v)=>[x+rx*Math.cos(u)*Math.sin(v),y+ry*Math.sin(u)*Math.sin(v),z+rz*Math.cos(v)],n=a=>norm([(a[0]-x)/(rx*rx),(a[1]-y)/(ry*ry),(a[2]-z)/(rz*rz)]);for(let i=0;i<7;i++)for(let j=0;j<4;j++){const a=p(i*Math.PI*2/7,j*Math.PI/4),b=p((i+1)*Math.PI*2/7,j*Math.PI/4),c=p((i+1)*Math.PI*2/7,(j+1)*Math.PI/4),d=p(i*Math.PI*2/7,(j+1)*Math.PI/4);tri(a,b,c,col,m,[n(a),n(b),n(c)]);tri(a,c,d,col,m,[n(a),n(c),n(d)]);}};
 const palette={grass:rgb("#657b45"),lawn:rgb("#829650"),paving:rgb("#b7ada0"),road:rgb("#454b4c"),curb:rgb("#d2c7b5"),water:rgb("#15535f"),wood:rgb("#876a4e"),white:rgb("#ded4bf"),metal:rgb("#687477"),glass:rgb("#476d79")};
 const tree=(x,y,k,size=1)=>{const h=(2.45+rand(x,y,k)*2.1)*size,green=rgb(["#344c2d","#526a35","#777b3b","#304b36","#87633b"][Math.floor(rand(k,x,y)*5)]);box(x-.12*size,y-.12*size,0,.24*size,.24*size,h*.73,palette.wood);for(let j=0;j<8;j++){const angle=j*2.399+rand(x,y)*4,r=h*(j? .17+rand(k,j,7)*.29:0),scale=.24+rand(k,j,8)*.17;sphere(x+Math.cos(angle)*r,y+Math.sin(angle)*r,h*(.64+rand(k,j,6)*.43),h*scale,h*scale*(.79+rand(k,j,2)*.44),h*(.24+rand(k,j,3)*.18),mul(green,.70+rand(k,j,4)*.49),12);}};
 const roof=(x,y,w,d,z,h,c)=>{const a=[x,y,z],b=[x+w,y,z],c1=[x+w,y+d,z],d1=[x,y+d,z],r=[x+w*.5,y,z+h],s=[x+w*.5,y+d,z+h];quad(a,r,s,d1,c,8);quad(r,b,c1,s,mul(c,.94),8);tri(a,b,r,mul(c,.8));tri(d1,c1,s,mul(c,.9));};
 // Layered facade planes rather than a mesh box for every tiny window.
 const windows=(x,y,w,d,z,h,k,tall=false)=>{
  const floors=Math.max(1,Math.floor(h/1.7)),nx=Math.max(1,Math.floor(w/1.15)),ny=Math.max(1,Math.floor(d/1.15));
  const frame=rgb(tall?"#718181":"#cec2af"),reveal=rgb("#454c48"),sill=rgb("#c6bbaa");
  for(let f=0;f<floors;f++){const zz=z+.6+f*1.7;if(zz+.7>z+h)break;
   for(let side=0;side<2;side++){const count=side?ny:nx,span=side?d:w;
    const face=(u,v,ww,hh,offset,col,mat)=>{if(side){const xx=x+w+offset;quad([xx,y+u,v],[xx,y+u+ww,v],[xx,y+u+ww,v+hh],[xx,y+u,v+hh],col,mat);}else{const yy=y+d+offset;quad([x+u+ww,yy,v],[x+u,yy,v],[x+u,yy,v+hh],[x+u+ww,yy,v+hh],col,mat);}};
    for(let i=0;i<count;i++){const u=(i+.18)*span/count,ww=span/count*.58,lit=night&&rand(k+side*8,f,i)>.44||sunset&&rand(k+side*8,f,i)>.86;
     face(u-.045,zz-.045,ww+.09,.82,.012,reveal,13);
     face(u,zz,ww,.73,.025,frame,13);
     face(u+.055,zz+.055,Math.max(.04,ww-.11),.62,.037,lit?rgb("#f4c98b"):mul(palette.glass,.78+rand(k,i,f)*.48),lit?5:4);
     face(u+ww*.48,zz+.055,.028,.62,.044,frame,13);
     face(u-.06,zz-.075,ww+.12,.047,.07,sill,13);
     if(!tall&&rand(k,i,f+8)>.67)face(u+.06,zz+.44,ww-.12,.23,.045,mul(frame,.85),13);
    }
   }
  }
 };
 const building=(x,y,w,d,h,kind,k,place=null)=>{buildings++;forms.add(kind);if(place)landmarks.add(place.kind||"generic");const colors=kind==="glass-tower"?["#5b859d","#7394a7","#486e8a"]:seoul?["#d0d2cd","#b8c0c9","#a5b1ba","#d5d1c8"]:kind==="tower"?["#a1b3b2","#839fa8","#b7b1a1"]:["#d6bd9e","#c8b9a5","#bd8770","#c4c5b8","#d8ccae","#a4b3a4"],col=rgb(colors[Math.floor(rand(x,y,k)*colors.length)]),z=.16;
  floor(x-.35,y-.35,w+.7,d+.7,.08,palette.paving,3);
  if(kind==="glass-tower"){box(x,y,z,w,d,h,col,4);const frame=rgb("#a7b6bd");for(let f=1;f*2.15<h;f++){const zz=z+f*2.15;box(x-.02,y+d+.012,zz,w+.04,.035,.06,frame,13);box(x+w+.012,y-.02,zz,.035,d+.04,.06,frame,13);}for(let n=1;n<Math.ceil(w/.95);n++)box(x+n*w/Math.ceil(w/.95),y+d+.025,z,.045,.045,h,frame,13);for(let n=1;n<Math.ceil(d/.95);n++)box(x+w+.025,y+n*d/Math.ceil(d/.95),z,.045,.045,h,frame,13);box(x-.15,y-.15,z+h,w+.3,d+.3,.32,frame,13);box(x+w*.2,y+d*.2,z+h+.32,w*.6,d*.6,2.3,col,6);if(rand(k,6)>.55)box(x+w*.5,y+d*.5,z+h+2.6,.12,.12,4,palette.metal);box(x-.08,y+d+.03,z,w+.16,.12,2.3,palette.glass,4);return;}
  const masonry=kind==='industrial'||kind==='shop'||(!['tower','civic'].includes(kind)&&rand(k,19)>.62),material=masonry?10:11;box(x,y,z,w,d,h,col,material);windows(x,y,w,d,z,h,k,kind==="tower");
  if(kind!=='house'&&kind!=='industrial'){box(x-.08,y-.08,z+h-.12,w+.16,d+.16,.22,mul(col,.9),11);box(x+.12,y+.12,z+h+.1,w-.24,.12,.28,mul(col,.86),11);box(x+.12,y+d-.24,z+h+.1,w-.24,.12,.28,mul(col,.86),11);box(x+.12,y+.12,z+h+.1,.12,d-.24,.28,mul(col,.86),11);box(x+w-.24,y+.12,z+h+.1,.12,d-.24,.28,mul(col,.86),11);}
  if(kind==='house'){box(x+w*.43,y+d+.02,.16,w*.15,.06,1.65,rgb('#564c41'),13);box(x+w*.41,y+d+.04,1.81,w*.19,.12,.12,palette.white,11);}
  if(kind==='residence'||kind==='civic'){for(let f=1;f*2.3<h-.4;f++){box(x-.03,y+d+.015,f*2.3,w+.06,.11,.09,mul(col,.83),11);box(x+w+.015,y-.03,f*2.3,.11,d+.06,.09,mul(col,.83),11);}}
  if(kind==="house"){roof(x-.25,y-.25,w+.5,d+.5,z+h,1.5+rand(k)*.8,rgb(rand(k,2)>.5?"#8c4935":"#454f52"));box(x+w*.7,y+d*.35,h+.1,.5,.55,2.3,rgb("#a77963"),6);box(x+w*.26,y+d,z,w*.48,1.35,.2,palette.paving);box(x+w*.25,y+d,2,w*.5,1.4,.18,palette.white);for(const q of [.27,.72])box(x+w*q,y+d+1.1,.2,.12,.12,1.8,palette.white);}
  else if(kind==="tower"){box(x+w*.14,y+d*.12,z+h,w*.72,d*.76,2.5+rand(k)*2.5,col,6);windows(x+w*.14,y+d*.12,w*.72,d*.76,z+h,2.5,k+23,true);box(x+w*.35,y+d*.35,z+h+2.5,w*.3,d*.3,2,palette.metal);for(let i=0;i<4;i++)box(x+w*.14+i*w*.22,y+d+.02,z,.12,.14,h,mul(col,.85));if(rand(k,3)>.45)box(x+w*.5,y+d*.5,z+h+4,.12,.12,3.2,palette.metal);}
  else if(kind==="residence"){for(let f=1;f*2.3<h-.8;f++){let zz=f*2.3;box(x+w*.12,y+d,zz,w*.76,1.05,.18,palette.white);box(x+w*.12,y+d+.95,zz+.18,w*.76,.1,.64,palette.metal);for(let n=0;n<3;n++)box(x+w*(.15+n*.34),y+d+.02,zz+.18,.1,1,.65,palette.metal);}box(x+w*.3,y+d*.2,h+.16,w*.4,d*.35,1.6,col);floor(x+.3,y+d*.68,w-.6,d*.25,h+.2,palette.lawn,1);}
  else if(kind==="industrial"){for(let i=0;i<3;i++)roof(x+i*w/3,y,w/3,d,h+.16,1.15,palette.metal);box(x+w*.31,y+d,.2,w*.38,.08,1.8,palette.metal);for(let j=0;j<5;j++)box(x+w*.31,y+d+.09,.4+j*.31,w*.38,.045,.04,palette.white);}
  else if(kind==="civic"){box(x+w*.1,y+d-.1,.15,w*.8,1.6,.22,palette.paving);box(x+w*.07,y+d-.2,2.35,w*.86,1.75,.35,palette.white);for(let i=0;i<5;i++)box(x+w*(.12+i*.19),y+d+1.1,.36,.17,.17,2,palette.white);box(x+w*.25,y+d*.2,h+.16,w*.5,d*.55,1.2,mul(col,.88));}
  else{box(x,y+d,.25,w,.08,1.5,palette.glass,4);for(let i=0;i<6;i++)box(x+i*w/6,y+d,.0,.08,.12,1.9,palette.white);for(let i=0;i<6;i++)box(x+i*w/6,y+d,2,w/6,1.1,.16,i%2?palette.white:rgb("#985a4f"));box(x+w*.2,y+d*.22,h+.16,w*.38,d*.35,.8,palette.metal);}
 };
 const ring=(x,y,rx,ry,z,thickness,height,col,m=0)=>{for(let i=0;i<40;i++){const a=i*Math.PI/20,b=(i+1)*Math.PI/20,p=(angle,inset,h)=>[x+(rx-inset)*Math.cos(angle),y+(ry-inset)*Math.sin(angle),h];quad(p(a,0,z),p(b,0,z),p(b,0,z+height),p(a,0,z+height),col,m);quad(p(a,0,z+height),p(b,0,z+height),p(b,thickness,z+height),p(a,thickness,z+height),mul(col,1.08),m);quad(p(b,thickness,z),p(a,thickness,z),p(a,thickness,z+height),p(b,thickness,z+height),mul(col,.83),m);}};
 const lamp=(x,y,k)=>{box(x-.06,y-.06,.1,.12,.12,1.9,palette.metal);box(x-.16,y-.16,1.94,.32,.32,.16,night||sunset?rgb("#ffcf83"):palette.white,night||sunset?5:0);};
 const landmark=(p,k)=>{const {x,y}=p,kind=p.kind;landmarks.add(kind);forms.add(kind);buildings++;
  if(kind==="arena"){floor(x-6,y-5,12,10,.06,palette.paving,3);ring(x,y,5.3,4.1,.18,.7,2.6,palette.metal,6);ring(x,y,5.55,4.35,2.78,1.45,.45,rgb("#d6d2c3"),6);for(let i=0;i<12;i++){const a=i*Math.PI/6;box(x+Math.cos(a)*5.35-.12,y+Math.sin(a)*4.15-.12,.2,.24,.24,2.9,palette.white);}floor(x-2.6,y-1.7,5.2,3.4,.1,palette.lawn,1);for(let i=0;i<4;i++)lamp(x-5+i*3.2,y+4.8,k+i);return;}
  if(kind==="airport"||kind==="train"){const w=kind==="airport"?12:9,d=6;floor(x-w/2-1,y-d/2-1,w+2,d+2,.07,palette.paving,3);box(x-w/2,y-d/2,.15,w,d,2.5,palette.glass,4);for(let n=0;n<9;n++)box(x-w/2+n*w/8,y-d/2-.05,.15,.14,d+.1,2.6,palette.white);roof(x-w/2-.2,y-d/2-.2,w+.4,d+.4,2.8,1.4,palette.metal);if(kind==="airport"){for(let n=0;n<2;n++){const a=x-4+n*7,b=y+4.5;box(a-.23,b-1.4,.12,.46,2.8,.37,palette.white);quad([a-1.5,b+.25,.37],[a+1.5,b+.25,.37],[a+.25,b-.8,.37],[a-.25,b-.8,.37],palette.white);}}else{for(let n=0;n<2;n++){const a=x-w/2,b=y+3+n*.8;strip([[a,b],[a+w,b]],.08,.12,palette.metal,6);}}return;}
  if(kind==="club"||kind==="venue"||kind==="theater"||kind==="theatre"){floor(x-5,y-4,10,8,.1,palette.paving,3);building(x-4.5,y-3.5,8.5,3,3.4,"industrial",k);building(x-4.5,y-.45,2.9,3.6,2.9,"shop",k+3);floor(x-1.5,y-.3,5.4,3.8,.13,rgb("#8d7961"),3);box(x+2.4,y+.2,.14,1.4,2.7,.35,palette.metal);for(let n=0;n<5;n++){const a=x-.8+n*.83;box(a,y+2.9,.14,.13,.13,1.7,palette.metal);box(a-.09,y+2.82,1.8,.31,.24,.17,night||sunset?rgb("#ffc78c"):palette.white,night||sunset?5:0);}tree(x+3.7,y+3.4,k,.72);return;}
 };
 const park=(x,y,w,d,k)=>{floor(x,y,w,d,.07,palette.lawn,1);const cx=x+w*.5,cy=y+d*.5;strip([[x+1,y+1],[cx-2,cy-2],[cx+2,cy+1],[x+w-1,y+d-1]],.9,.09,palette.paving,3);for(let i=0;i<11;i++)tree(x+1+rand(k,i,1)*(w-2),y+1+rand(k,i,2)*(d-2),k+i,.65+rand(k,i)*.45);if(w>10&&d>10){ring(cx,cy,2.6,1.85,.08,.32,.19,palette.white,6);floor(cx-1.8,cy-1.15,3.6,2.3,.10,palette.water,2);box(cx-.25,cy-.25,.1,.5,.5,.6,palette.white);for(let i=0;i<4;i++){const a=i*Math.PI/2;lamp(cx+Math.cos(a)*3.4,cy+Math.sin(a)*2.5,k+i);}}};
 // Broad continuous water and irregular shoreline, plus landscaped promenades.
 floor(-240,-240,480,480,-.7,palette.water,2);
 const shore=[];for(let x=-140;x<=200;x+=4){const y=(seoul?8:-10)+6.4*Math.sin(x*.055)+2.8*Math.sin(x*.15);shore.push([x,y]);}
 for(let i=1;i<shore.length;i++){const [x,y]=shore[i-1],[a,b]=shore[i];quad([x,y,0],[a,b,0],[a,215,0],[x,215,0],palette.grass,1);quad([x,y,-.65],[a,b,-.65],[a,b,0],[x,y,0],palette.wood,6);strip([[x,y-.65],[a,b-.65]],.75,-.49,rgb("#8ab6ac"),7);strip([[x,y-1.65],[a,b-1.65]],.42,-.53,rgb("#98c4b7"),7);}
 strip(shore.map(([x,y])=>[x,y+1.1]),1.6,.04,palette.curb,3);
 strip(shore.map(([x,y])=>[x,y+4.1]),3.5,.045,palette.road,9);for(let n=0;n<shore.length;n++){const [x,y]=shore[n];if(n%2===0)lamp(x,y+1.35,n);if(n%3===0)tree(x,y+7.8,n,.72);if(n<shore.length-1){const [a,b]=shore[n+1];strip([[x,y+.12],[a,b+.12]],.20,.37,palette.metal,6);}}
 if(seoul){floor(-140,-145,340,110,0,palette.grass,1);for(let x=-110;x<160;x+=7){const a=[x,-67,0],b=[x+7,-67,0],c=[x+3.5,-97,18+rand(x,7)*24],d=[x+7,-126,0],e=[x,-126,0];const col=rgb("#344b48");tri(a,b,c,mul(col,.83+rand(x,8)*.3),1);tri(b,d,c,col,1);tri(d,e,c,mul(col,.7),1);tri(e,a,c,mul(col,.85),1);}strip([[-140,-34],[200,-34]],3,.04,palette.curb,3);for(let x=-45;x<130;x+=9){building(x,-45-rand(x)*8,6,6,16+rand(x,2)*25,"glass-tower",x);if(x%3===0)tree(x,-37,x,.7);}}
 const xs=[-40,-9,12,31,51,74,94,116,140],ys=(seoul?[17,16,36,56,76,96,119,143]:[0,16,36,56,68,82,96,119,143]).filter((x,i,a)=>i===0||x>a[i-1]);
 if(!seoul){
  const north=[],south=[];
  for(let x=-140;x<=200;x+=4){north.push([x,baRiverY(x)-5]);south.push([x,baRiverY(x)+5]);}
  for(let i=1;i<north.length;i++){const [x,y]=north[i-1],[a,b]=north[i],c=south[i],d=south[i-1];quad([x,y,.015],[a,b,.015],[...c,.015],[...d,.015],palette.water,2);for(const bank of [north,south]){const p=bank[i-1],q=bank[i],side=bank===north?-1:1;strip([p,q],.55,.035,rgb("#a2c5b9"),7);strip([[p[0],p[1]+side*.95],[q[0],q[1]+side*.95]],1.25,.04,palette.curb,3);}}
  for(let i=0;i<north.length;i+=3){const [x,y]=north[i];if(!baBridges.some(b=>Math.abs(b-x)<5)){lamp(x,y-1.6,i);tree(x,south[i][1]+1.9,i,.64);}}
 }
 const occupied=(x,y,w,d)=>places.some(p=>p.x>x-3&&p.x<x+w+3&&p.y>y-3&&p.y<y+d+3);
 for(let j=0;j<ys.length-1;j++)for(let i=0;i<xs.length-1;i++){const x=xs[i]+2.8,y=ys[j]+2.8,w=xs[i+1]-xs[i]-5.6,d=ys[j+1]-ys[j]-5.6,k=i*37+j*11,r=rand(i,j),downtown=seoul?(j<4||i>=2&&i<=5):i<4&&j<3;
  if(w<3||d<3||(!seoul&&ys[j]===68))continue;
  if((seoul?(i===1&&j===2||i===6&&j===4||j===5&&r>.88):(i===4&&j===1||i===2&&j===2||y>82&&r>.76))&&!occupied(x,y,w,d)){park(x,y,w,d,k);continue;}
  floor(x,y,w,d,.03,seoul||downtown?palette.paving:palette.lawn,seoul||downtown?3:1);
  if(seoul){
   // Dense mixed-use districts: slab apartments, glass offices and narrow shops.
   const cols=w>16?3:2,rows=2,sw=w/cols,sd=d/rows;
   for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const n=row*cols+col,rr=rand(k,n,4),bw=sw*(.66+rr*.13),bd=sd*(.62+rand(k,n,5)*.15),bx=x+col*sw+(sw-bw)/2,by=y+row*sd+(sd-bd)/2;
    if(occupied(bx,by,bw,bd))continue;
    const major=(i===3||i===4||j===1),kind=major&&rr>.28||downtown&&rr>.66?"glass-tower":rr>.27?"residence":"shop";
    const h=kind==="glass-tower"?24+rr*22:kind==="residence"?12+rr*14:5+rr*5;
    building(bx,by,bw,bd,h,kind,k+n);
    if(kind==="shop"){const c=rgb(["#b75676","#3e94a5","#dda650","#778bb8"][n%4]);box(bx+.15,by+bd+.06,2.2,bw-.3,.12,.58,night?mul(c,1.3):c,night?5:0);}
   }
   // Sidewalk retail and narrow service lanes rather than detached lawns.
   strip([[x+w/2,y+.25],[x+w/2,y+d-.25]],.65,.07,palette.road,9);
   if(r>.28)tree(x+.35,y+d-.45,k,.55);
   lamp(x+w-.3,y+d-.3,k);
  }else{
   const residential=y>82,creative=!residential&&i>=4&&y>=36,central=!residential&&!creative,cols=central?3:2,rows=residential?1:2,sw=w/cols,sd=d/rows;
   if(residential){floor(x,y,w,d,.045,palette.lawn,1);strip([[x+.6,y+d*.18],[x+w*.32,y+d*.42],[x+w*.65,y+d*.3],[x+w-.6,y+d*.72]],.72,.09,palette.paving,3);}
   if(creative)floor(x,y,w,d,.045,rgb("#a49886"),3);
   for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const n=row*cols+col,rr=rand(k,n,4),bw=sw*(central?.78:creative?.78:.56),bd=sd*(central?.72:creative?.64:.42),bx=x+col*sw+(sw-bw)/2,by=y+row*sd+(sd-bd)/2+(residential?(rr-.5)*2:0);
    if(occupied(bx,by,bw,bd))continue;
    const kind=residential?(rr>.24?"house":"residence"):creative?(rr>.40?"industrial":rr>.17?"shop":"civic"):rr>.72?"tower":rr>.48?"civic":rr>.15?"residence":"shop";
    const h=kind==="tower"?12+rr*10:kind==="civic"?4.2+rr*2:kind==="residence"?3.8+rr*(residential?3:6):kind==="house"?2.5+rr*1.2:3.2+rr*1.1;
    building(bx,by,bw,bd,h,kind,k+n);
    if(creative&&kind==="industrial"){const mural=rgb(["#985b56","#547d79","#b69855","#746386"][n%4]);box(bx+.3,by+bd+.12,1.1,bw-.6,.045,.85,mural,10);}
   }
   for(let n=0;n<(residential?4:creative?1:2);n++)tree(x+.7+rand(k,n,3)*(w-1.4),y+d-.45,k+n,.55+rand(k,n,5)*.45);

  }
 }
 // Streets remain on the same logical route axes. Wider avenues, curbs,
 // crossings, service lanes, street trees and vehicles make the city legible.
 const road=(points,w)=>{strip(points,w+.65,.08,palette.curb,3);strip(points,w,.11,palette.road,9);};
 for(const x of xs){const width=x===51?3.8:2.1;if(seoul)road([[x,17],[x,143]],width);else{road([[x,0],[x,68]],width);road([[x,82],[x,143]],width);}for(let y=20;y<140;y+=6)if(seoul||y<68||y>82)floor(x-.045,y,.09,1.8,.13,palette.white);}
 for(const y of ys){road([[-40,y],[140,y]],y===56?3.8:2.1);for(let x=-40;x<140;x+=7)floor(x,y-.045,1.8,.09,.13,palette.white);}
 for(const x of xs.slice(1,-1))for(const y of ys.slice(1,-1)){for(let i=0;i<5;i++)floor(x-1.15+i*.46,y+1.1,.24,.65,.15,palette.white);}
 for(let i=0;i<58;i++){const x=xs[1+i%(xs.length-2)]+(i%2?.62:-.62),y=20+rand(i,42)*116;if(!seoul&&y>68&&y<82)continue;const col=rgb(["#b94e44","#d8d1c5","#41616b","#b1a162","#555b62"][i%5]);box(x-.37,y-.75,.12,.74,1.5,.37,col);box(x-.27,y-.39,.49,.54,.78,.29,palette.glass,4);if(night){box(x-.27,y-.77,.25,.14,.04,.11,rgb("#fff0bd"),5);box(x+.13,y-.77,.25,.14,.04,.11,rgb("#fff0bd"),5);}}
 // Port and bridge are full elevated meshes with pylons and cable strands.
 const bridge=(x,y0,y1)=>{const d=y1-y0,z=2.4,col=rgb(seoul?"#b9b0a0":"#a54a35");box(x-1.9,y0,z,3.8,d,.45,palette.road,9);for(const side of [-1,1]){box(x+side*1.85-.05,y0,z+.45,.1,d,.38,palette.metal);for(const y of [y0+d*.28,y0+d*.72]){box(x+side*2.1-.24,y-.45,0,.48,.9,11,col,6);for(let j=0;j<8;j++){const a=y+(j-3.5)*d*.055,b=y;const p=[x+side*1.9,a,z+.55],q=[x+side*2.1,b,10.8],e=[p[0]+.06,p[1],p[2]],f=[q[0]+.06,q[1],q[2]];quad(p,e,f,q,mul(col,.75));}}}for(const y of [y0+d*.28,y0+d*.72])box(x-2.3,y-.2,10.1,4.6,.4,.45,col,6);};
 if(seoul){bridge(31,-34,18);bridge(94,-34,18);}else{for(const x of baBridges){bridge(x,67,83);box(x-1.9,65,.1,3.8,2,.35,palette.road,9);box(x-1.9,83,.1,3.8,2,.35,palette.road,9);}floor(-30,-16,19,7,-.05,palette.paving,3);floor(-28,-23,2,9,0,palette.wood,6);floor(-21,-23,2,9,0,palette.wood,6);for(let i=0;i<4;i++)box(-30+i*5,-15,.03,.18,.18,.7,palette.metal);const a=-34,b=-11;box(a-.65,b-.65,0,1.3,1.3,3.7,palette.white,6);box(a-.76,b-.76,3.7,1.52,1.52,.25,palette.metal);box(a-.45,b-.45,3.95,.9,.9,.7,night||sunset?rgb("#ffd38d"):palette.glass,night||sunset?5:4);roof(a-.65,b-.65,1.3,1.3,4.65,.65,rgb("#9b4f39"));}
 for(let i=0;i<9;i++){const x=-28+i*15,y=(seoul?-19:-21)-rand(i,4)*8;box(x-.48,y-1.6,-.25,.96,3.2,.43,palette.white);box(x-.3,y-.4,.18,.6,1.1,.45,palette.glass,4);if(i%3===0){box(x-.04,y-.1,.2,.08,.08,2.8,palette.metal);tri([x,y-.1,.8],[x,y-.1,3],[x,y+1.1,.8],palette.white);}}
 for(const p of places){const kind=p.kind||"generic",x=p.x,y=p.y,k=Math.round(x*31+y);if(["arena","airport","train","club","venue","theater","theatre"].includes(kind)){landmark(p,k);continue;}if(["park","waterfront","marina","lookout","bridge","metro"].includes(kind)){if(kind==="park")park(x-3,y-3,6,6,k);continue;}
  const {form,w,d,h}=namedBuilding(p);
  building(x-w/2,y-d/2,w,d,h,form,k,p);
 }
 return {vertices:new Float32Array(scene),forms:[...forms],landmarks:[...landmarks],buildings};
}
function world3DRender(scene,light,world){
 if(!worldGL){const surface=document.createElement("canvas");surface.width=2400;surface.height=1440;const gl=surface.getContext("webgl",{alpha:false,antialias:true,depth:true,preserveDrawingBuffer:true,powerPreference:"low-power"});if(!gl)throw Error("WebGL unavailable");
 const shader=(type,source)=>{const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){const error=gl.getShaderInfoLog(sh);gl.deleteShader(sh);throw Error(error||"World shader failed");}return sh;};
 const program=(vs,fs)=>{const p=gl.createProgram(),a=shader(gl.VERTEX_SHADER,vs),b=shader(gl.FRAGMENT_SHADER,fs);gl.attachShader(p,a);gl.attachShader(p,b);gl.linkProgram(p);gl.deleteShader(a);gl.deleteShader(b);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;};
 const shadowTransform="vec3 lightPoint(vec3 p){vec3 q=p-vec3(50.0,50.0,0.0);return vec3(dot(q,vec3(0.67,0.74,0.0))/205.0,dot(q,vec3(-0.50,0.45,-0.74))/205.0,-dot(q,vec3(-0.55,0.50,0.67))/230.0);}";
 const shadow=program("attribute vec3 pos;"+shadowTransform+"void main(){gl_Position=vec4(lightPoint(pos),1.0);}","precision highp float;void main(){float z=gl_FragCoord.z*255.0;gl_FragColor=vec4(floor(z)/255.0,fract(z),0.0,1.0);}");
 const vert="attribute vec3 pos;attribute vec3 normal;attribute vec3 color;attribute float mat;varying vec3 vP;varying vec3 vN;varying vec3 vC;varying float vM;varying vec3 vS;"+shadowTransform+"void main(){vP=pos;vN=normal;vC=color;vM=mat;vS=lightPoint(pos)*0.5+0.5;float x=(500.0+(pos.x-pos.y)*4.2)/500.0-1.0;float y=1.0-(102.0+(pos.x+pos.y)*2.15-pos.z*6.0)/300.0;float depth=-(pos.x+pos.y)*0.0019-pos.z*0.007;gl_Position=vec4(x,y,depth,1.0);}";
 const frag="precision highp float;\nvarying vec3 vP;varying vec3 vN;varying vec3 vC;varying float vM;varying vec3 vS;\nuniform sampler2D shadows;uniform float mood;uniform float seoul;\nfloat hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}\nfloat fbm(vec2 p){return noise(p)*.55+noise(p*2.07+11.3)*.29+noise(p*4.13-7.2)*.16;}\nfloat depthAt(vec2 p){vec2 z=texture2D(shadows,p).rg;return z.x+z.y/255.0;}\nfloat edge(float u,float width){return smoothstep(0.0,width,min(fract(u),1.0-fract(u)));}\nvoid main(){\n vec3 n=normalize(vN),c=vC;\n float grain=noise(vP.xy*13.0+vP.z*vec2(8.0,5.0)),broad=fbm(vP.xy*.42);\n vec3 sun=normalize(vec3(-.55,.50,.67));float sh=1.0;\n if(vS.x>0.003&&vS.x<.997&&vS.y>.003&&vS.y<.997){sh=0.0;for(int x=-1;x<=1;x++){for(int y=-1;y<=1;y++){sh+=step(vS.z-.0019,depthAt(vS.xy+vec2(float(x),float(y))*1.25/1024.0))/9.0;}}}\n vec2 wall=vec2(abs(n.x)>abs(n.y)?vP.y:vP.x,vP.z);\n if(vM>.5&&vM<1.5){c*=.77+grain*.14+broad*.22;}\n else if(vM>11.5&&vM<12.5){float leaves=fbm(vP.xy*7.0+vP.z*vec2(4.0,-5.0));float pockets=noise(vP.xy*2.0+vP.z*vec2(1.3,1.7));c*=.51+leaves*.64+pockets*.25;}\n else if(vM>2.5&&vM<3.5){float paving=edge(vP.x*1.55,.035)*edge(vP.y*1.55,.035);c*=.88+grain*.12+paving*.08;}\n else if(vM>8.5&&vM<9.5){c*=.82+grain*.18+broad*.16;}\n else if(vM>9.5&&vM<10.5){vec2 uv=wall*vec2(2.1,4.6);uv.x+=mod(floor(uv.y),2.0)*.5;float joint=edge(uv.x,.065)*edge(uv.y,.075);float brick=hash(floor(uv));c=mix(c*.69,c*(.82+brick*.28+grain*.08),joint);}\n else if(vM>10.5&&vM<11.5){float stain=fbm(wall*1.7);c*=.83+stain*.23+grain*.09;float base=clamp(vP.z*.9,0.0,1.0);c*=.86+.14*base;}\n else if(vM>7.5&&vM<8.5){vec2 tiles=vec2(vP.y*2.6,vP.x*3.4+vP.z*.5);tiles.x+=mod(floor(tiles.y),2.0)*.5;float seam=edge(tiles.x,.08)*edge(tiles.y,.08);c*=.67+seam*.23+hash(floor(tiles))*.16;}\n else if(vM>5.5&&vM<6.5){c*=.87+fbm(wall*5.0)*.24;}\n else c*=.93+grain*.11;\n float diffuse=max(dot(n,sun),0.0);\n vec3 ambient=mood>1.5?vec3(.26,.34,.52):mood>.5?vec3(.48,.43,.46):vec3(.54,.60,.65);\n vec3 direct=mood>1.5?vec3(.19,.24,.39):mood>.5?vec3(1.08,.76,.48):vec3(.99,.91,.78);\n vec3 outc=c*(ambient+direct*diffuse*(.20+.80*sh));if(seoul>.5&&mood>1.5){outc*=vec3(.77,.84,1.03);if(vM>8.5&&vM<9.5||vM>2.5&&vM<3.5){float pool=pow(.5+.5*cos(vP.x*.75+vP.y*.55),15.0);outc+=vec3(.46,.30,.15)*pool*.25;}}\n if(vM>1.5&&vM<2.5){\n   vec2 p=vP.xy;float swell=fbm(p*vec2(.31,.78));float r1=noise(vec2(p.x*1.9+p.y*.7,p.y*8.2));float r2=noise(vec2(p.x*4.7-p.y*.9,p.y*14.6));float fine=hash(floor(p*28.0));\n   float shoreY=mix(-10.0,8.0,seoul)+6.4*sin(p.x*.055)+2.8*sin(p.x*.15);\n   float bank=abs(abs(p.y-(75.0+1.35*sin(p.x*.045)))-5.0);float coast=vP.z<-.3?1.0-smoothstep(.1,8.0,abs(p.y-shoreY)):seoul<.5?1.0-smoothstep(.1,4.0,bank):0.0;\n   vec3 deep=mix(vec3(.025,.14,.20),vec3(.08,.35,.40),swell);vec3 shallows=vec3(.15,.49,.47);\n   outc=mix(deep,shallows,coast*.68);\n   float spec=pow(clamp(.48*r1+.40*r2+.12*fine,0.0,1.0),7.0);\n   float glitter=smoothstep(.72,.98,r1*.54+r2*.46)*(.35+.65*fine);\n   vec3 reflected=mood>1.5?vec3(.36,.56,.78):mood>.5?vec3(1.0,.76,.45):vec3(.72,.91,.94);\n   outc+=reflected*(spec*.58+glitter*.37);if(seoul<.5&&mood>.5&&mood<1.5){float glow=exp(-pow((p.x-15.0)/28.0,2.0));outc+=vec3(.42,.20,.055)*glow*(.22+spec+glitter); }\n   outc*=.88+.12*sh;\n   if(mood>1.5){outc*=vec3(.42,.64,.87);if(seoul>.5){float bands=pow(.5+.5*sin(p.x*1.28+sin(p.x*.21)*3.0),14.0);float shimmer=pow(noise(vec2(p.x*2.4,p.y*13.0)),1.7);float distanceToBank=min(abs(p.y-shoreY),abs(p.y+34.0));float falloff=exp(-distanceToBank*.12);outc+=vec3(.92,.62,.27)*bands*shimmer*falloff*.85;}}\n }else if(vM>6.5&&vM<7.5){\n   float broken=smoothstep(.36,.76,fbm(vP.xy*vec2(2.9,7.0)));\n   outc=mix(vec3(.08,.34,.39),vec3(.78,.91,.85),broken*.77);if(mood>1.5)outc*=vec3(.40,.59,.78);\n }else if(vM>3.5&&vM<4.5){\n   float reflection=fbm(vec2(wall.x*.5,wall.y*.32));outc=mix(outc,vec3(.27,.43,.49)*(mood>1.5?.46:1.0),.32+reflection*.31);outc+=vec3(.09,.12,.12)*smoothstep(.63,.9,reflection);if(seoul>.5&&mood>1.5&&abs(n.z)<.3&&vP.z>1.9){vec2 uv=vec2(wall.x/1.05,wall.y/2.15);vec2 cell=floor(uv);float lit=step(.57,hash(cell+floor(vP.xy*.23)*13.0));float pane=smoothstep(.04,.13,fract(uv.x))*(1.0-smoothstep(.86,.96,fract(uv.x)))*smoothstep(.12,.22,fract(uv.y))*(1.0-smoothstep(.70,.83,fract(uv.y)));outc+=mix(vec3(.92,.64,.32),vec3(.48,.65,.92),step(.77,hash(cell+31.0)))*pane*lit*.95;}\n }else if(vM>4.5&&vM<5.5)outc=c*(mood>1.5?1.13:1.0);\n gl_FragColor=vec4(clamp(outc,0.0,1.0),1.0);\n}";
 const main=program(vert,frag),texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1024,1024,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);const fb=gl.createFramebuffer(),depth=gl.createRenderbuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,1024,1024);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error("World shadow framebuffer unavailable");gl.bindFramebuffer(gl.FRAMEBUFFER,null);worldGL={surface,gl,shadow,main,texture,fb,buffer:gl.createBuffer()};surface.addEventListener("webglcontextlost",e=>{e.preventDefault();worldGL=null;});
 }
 const {surface,gl,shadow,main,texture,fb,buffer}=worldGL;if(gl.isContextLost())throw Error("World graphics context lost");gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,scene.vertices,gl.STREAM_DRAW);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);
 const attr=(p,name,n,offset)=>{const loc=gl.getAttribLocation(p,name);if(loc>=0){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,n,gl.FLOAT,false,40,offset);return loc;}return -1;};
 gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.viewport(0,0,1024,1024);gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(shadow);const a=attr(shadow,"pos",3,0);gl.drawArrays(gl.TRIANGLES,0,scene.vertices.length/10);if(a>=0)gl.disableVertexAttribArray(a);
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,surface.width,surface.height);gl.clearColor(.13,.29,.32,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(main);const attrs=[attr(main,"pos",3,0),attr(main,"normal",3,12),attr(main,"color",3,24),attr(main,"mat",1,36)];gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(gl.getUniformLocation(main,"shadows"),0);gl.uniform1f(gl.getUniformLocation(main,"mood"),light==="night"?2:light==="evening"?1:0);gl.uniform1f(gl.getUniformLocation(main,"seoul"),world==="seoul"?1:0);gl.drawArrays(gl.TRIANGLES,0,scene.vertices.length/10);for(const i of attrs)if(i>=0)gl.disableVertexAttribArray(i);if(gl.getError()!==gl.NO_ERROR)throw Error("World graphics draw failed");return surface;
}
export function cityIllustration(world,light,places){
 try{const scene=world3DScene(world,light,places),surface=world3DRender(scene,light,world),canvas=el("canvas",undefined,"world-city-art");canvas.width=surface.width;canvas.height=surface.height;const ctx=canvas.getContext("2d");if(!ctx)throw Error("World display unavailable");ctx.drawImage(surface,0,0);Object.assign(canvas.dataset,{world,light,renderer:"webgl",scenery:"world-3d-v5",buildings:String(scene.buildings),forms:scene.forms.sort().join(","),landmarks:scene.landmarks.sort().join(","),vertices:String(scene.vertices.length/10),ready:"true"});canvas.setAttribute("aria-hidden","true");return canvas;}catch(e){console.warn("World 3D unavailable; using illustration",e);const canvas=cityIllustrationFallback(world,light,places);canvas.dataset.renderer="raster-fallback";return canvas;}
}

function cityIllustrationFallback(world,light,places){
 const canvas=el("canvas",undefined,"world-city-art");canvas.width=2400;canvas.height=1440;canvas.dataset.world=world;canvas.dataset.light=light;canvas.dataset.renderer="raster";canvas.dataset.scenery="diorama-v7";canvas.setAttribute("aria-hidden","true");
 const ctx=canvas.getContext("2d");if(!ctx)return canvas;const scale=2.4;ctx.scale(scale,scale);const seoul=world==="seoul",night=light==="night",dusk=light==="evening",seedOffset=seoul?271:17;
 const random=(x,y,k=0)=>{const z=Math.sin(x*127.1+y*311.7+k*74.7+seedOffset)*43758.5453;return z-Math.floor(z);},P=cityProject;
 const path=pts=>{ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();};
 const fill=(pts,color,stroke=null,width=.45)=>{path(pts);ctx.fillStyle=color;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}};
 const line=(pts,color,width=1,dashes=[])=>{ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin="round";ctx.lineCap="round";ctx.setLineDash(dashes);ctx.stroke();ctx.setLineDash([]);};
 const plane=(x,y,w,d,z=0)=>[P(x,y,z),P(x+w,y,z),P(x+w,y+d,z),P(x,y+d,z)];
 const ellipse=(x,y,rx,ry,color)=>{ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();};
 const gradient=(x,y,x2,y2,stops)=>{const g=ctx.createLinearGradient(x,y,x2,y2);for(const [at,color] of stops)g.addColorStop(at,color);return g;};
 const shade=(color,f)=>{const n=parseInt(color.slice(1),16);return "#"+[n>>16,(n>>8)&255,n&255].map(v=>Math.round(Math.max(0,Math.min(255,v*f))).toString(16).padStart(2,"0")).join("");};
 const tone=c=>shade(c,night?.49:dusk?.83:1);
 const terrain=gradient(50,0,800,650,[[0,tone(seoul?"#76895e":"#89935f")],[.52,tone("#596c3d")],[1,tone("#364d32")]]);
 ctx.fillStyle=terrain;ctx.fillRect(0,0,1000,600);
 // A hand-shaped coastline, with a broader river and northern bank in Seoul.
 const shore=seoul?[[-65,15],[-30,10],[-12,13],[8,8],[29,12],[49,9],[71,13],[96,10],[119,14],[154,10]]:[[-65,-7],[-30,-11],[-12,-6],[8,-8],[27,-12],[47,-7],[68,-11],[92,-6],[118,-9],[154,-13]];
 const shorePx=shore.map(p=>P(...p)),water=[...shorePx,[1300,-250],[-300,-250]];
 ctx.save();path(water);ctx.clip();ctx.fillStyle=gradient(160,0,900,420,[[0,night?"#17324b":dusk?"#38696e":"#528d94"],[.45,night?"#102b3c":"#245f70"],[1,night?"#081e32":"#123b50"]]);ctx.fillRect(0,0,1000,600);
 // Layered small glints, wakes and ripples, instead of repeated wave icons.
 for(let i=0;i<8200;i++){const x=random(i,2)*1000,y=random(i,9)*600,w=.8+random(i,13)*8;const swell=.5+.5*Math.sin(x*.019+y*.075+Math.sin(y*.035)*2.2);ctx.globalAlpha=(.035+random(i,7)*.21)*(.4+.6*swell);line([[x,y],[x+w*.48,y-.25],[x+w,y+random(i,15)-.5]],dusk?"#eac698":night?"#9cc9e8":"#ccedda",.28+random(i,3)*.48);}
 if(seoul&&night){for(let n=0;n<32;n++){const x=-45+n*5.8,near=shore[Math.min(shore.length-1,Math.max(0,Math.floor((x+65)/22)))][1];for(let j=0;j<22;j++){const q=P(x+(random(n,j,11)-.5)*2.3,near-1-j*.75);ctx.globalAlpha=.28*(1-j/25)*random(n,j,12);line([[q[0]-2-random(n,j,13)*4,q[1]],[q[0]+2+random(n,j,14)*4,q[1]]],n%3===0?"#99b8ee":"#f6bf76",.5+random(n,j,15)*.7);}}}
 ctx.globalAlpha=.25;line(shorePx,night?"#50839d":"#83c8bc",17);ctx.globalAlpha=.60;line(shorePx,night?"#91beca":"#d6e8d3",3.2,[2,5,1,9]);
 ctx.globalAlpha=1;ctx.restore();line(shorePx,tone("#b6a48c"),13);line(shorePx,tone("#d8d0ae"),4);line(shorePx,night?"#7c9ba6":"#f0e0bf",.9);
 if(seoul){const bank=plane(-70,-65,230,32);fill(bank,gradient(200,0,750,200,[[0,tone("#526548")],[1,tone("#344c39")]]));for(let n=0;n<25;n++){const x=-78+n*9,peak=48+random(n,7)*72,a=P(x,-67),b=P(x+9,-67),c=P(x+4.5,-94,peak);fill([a,b,c],tone(n%2?"#475752":"#3e4d4b"));}line([P(-70,-33),P(160,-33)],tone("#9caa84"),4);}
 const xs=[-32,-9,12,31,51,74,94,116,140],ys=seoul?[-4,16,36,56,76,96,119,143]:[0,16,36,56,68,82,96,119,143],objects=[];const forms=new Set(),landmarkKinds=new Set();
 const tree=(x,y,size=1,k=0)=>objects.push({type:"tree",x,y,size,k});
 const building=(x,y,w,d,h,kind,k=0,place=null)=>objects.push({type:"building",x,y,w,d,h,kind,k,place});
 const park=(x,y,w,d,k)=>{fill(plane(x,y,w,d),gradient(...P(x,y),...P(x+w,y+d),[[0,tone("#7d9859")],[1,tone("#435f38")]]));const trail=[P(x+w*.11,y+d*.12),P(x+w*.25,y+d*.45),P(x+w*.75,y+d*.62),P(x+w*.88,y+d*.9)];line(trail,tone("#c8b797"),2.6);if(random(k,8)>.48){const [cx,cy]=P(x+w*.58,y+d*.35);ellipse(cx,cy,19,8,tone("#b5b99a"));ellipse(cx,cy,16,6,night?"#1b4351":"#478b8b");}for(let j=0;j<22;j++)tree(x+random(k,j,4)*w,y+random(k,j,6)*d,.65+random(k,j,8)*.85,j);};
 const known=places.filter(p=>p.kind),openKinds=new Set(["park","waterfront","marina","lookout","bridge","metro"]);
 const occupied=(x,y,w,d)=>known.some(p=>!openKinds.has(p.kind)&&p.x>x-3&&p.x<x+w+3&&p.y>y-3&&p.y<y+d+3);
 // Irregular individual footprints, terraces, courtyards and groups of houses.
 for(let j=0;j<ys.length-1;j++)for(let i=0;i<xs.length-1;i++){if(seoul&&j===0||!seoul&&ys[j]===68)continue;const x=xs[i]+2.1,y=ys[j]+2.1,w=xs[i+1]-xs[i]-4.2,d=ys[j+1]-ys[j]-4.2,k=i*23+j*13,r=random(i,j);
  const green=seoul?(i===1&&j===2||i===6&&j===4||j===6&&r>.9):((i>=4&&j===1)||(i===2&&j===2&&r>.35)||(y>82&&r>.76));
  if(green&&!occupied(x,y,w,d)){park(x,y,w,d,k);continue;}
  fill(plane(x,y,w,d),tone(r>.55?"#c4b7a0":"#b0a895"));fill(plane(x+.85,y+.85,w-1.7,d-1.7),tone((seoul?j>3:y>82)?"#88a66a":"#dfd4ba"));if(!occupied(x,y,w,d)&&r>.72&&j<4){fill(plane(x+w*.48,y+d*.55,w*.43,d*.33),tone("#a4b78a"));line([P(x+w*.55,y+d*.72),P(x+w*.86,y+d*.72)],tone("#eee1c9"),2);tree(x+w*.72,y+d*.65,1.45,k);}
  if(seoul){const cols=w>16?3:2,sw=w/cols,sd=d/2;for(let row=0;row<2;row++)for(let col=0;col<cols;col++){const n=row*cols+col,rr=random(k,n,4),bw=sw*.75,bd=sd*.72,bx=x+col*sw+(sw-bw)/2,by=y+row*sd+(sd-bd)/2;if(occupied(bx,by,bw,bd))continue;const tall=(i===3||i===4||j<4)&&rr>.36;building(bx,by,bw,bd,tall?98+rr*87:rr>.28?45+rr*45:22+rr*15,tall?"tower":rr>.28?"apartment":"shop",k+n);}}
  else{const residential=y>82,creative=!residential&&i>=4&&y>=36,central=!residential&&!creative,cols=central?3:2,rows=residential?1:2,sw=w/cols,sd=d/rows;for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){const n=row*cols+col,rr=random(k,n,4),bw=sw*(central?.78:creative?.78:.56),bd=sd*(central?.72:creative?.64:.42),bx=x+col*sw+(sw-bw)/2,by=y+row*sd+(sd-bd)/2;if(occupied(bx,by,bw,bd))continue;const kind=residential?rr>.24?"house":"apartment":creative?rr>.40?"warehouse":"shop":rr>.72?"tower":rr>.15?"apartment":"shop";building(bx,by,bw,bd,kind==="tower"?70+rr*43:kind==="apartment"?23+rr*(residential?16:32):kind==="house"?15+rr*12:22,kind,k+n);}if(residential)line([P(x+.6,y+d*.18),P(x+w*.32,y+d*.42),P(x+w*.65,y+d*.3),P(x+w-.6,y+d*.72)],tone("#c4b797"),2);}
  for(let n=0;n<(seoul?1:y>82?4:2);n++)tree(x+1+random(k,n,7)*(w-2),y+d-1,.53+random(k,n,8)*.45,n);
 }
 // Fine grain is painted on the ground before streets and architecture.
 for(let i=0;i<10500;i++){const x=random(i,42)*1000,y=random(i,43)*600;ctx.fillStyle=i%2?"#e9d9a013":"#14291217";ctx.fillRect(x,y,.5+random(i,44)*2,.45+random(i,45));}
 const road=(points,width,major=false)=>{const p=points.map(v=>P(...v));line(p,tone("#605b51"),width+5);line(p,tone("#c6bca5"),width+3);line(p,night?"#252d36":dusk?"#575450":"#626461",width);line(p,night?"#bba777":"#d4c5a0",major?.85:.5,major?[5,6]:[2,8]);};
 if(!seoul){const north=[],south=[];for(let x=-140;x<=200;x+=4){north.push(P(x,baRiverY(x)-5));south.push(P(x,baRiverY(x)+5));}ctx.save();path([...north,...south.slice().reverse()]);ctx.clip();ctx.fillStyle=gradient(100,200,850,600,[[0,night?"#102c43":dusk?"#427f82":"#59969e"],[1,night?"#071c2b":"#1b6374"]]);ctx.fillRect(0,0,1000,600);for(let i=0;i<3600;i++){const x=random(i,83)*1000,y=random(i,84)*600;ctx.globalAlpha=.07+random(i,85)*.16;line([[x,y],[x+2+random(i,86)*6,y]],dusk?"#f4c996":"#c4e3dd",.45);}ctx.globalAlpha=1;ctx.restore();for(const bank of [north,south]){line(bank,tone("#b7b0a1"),5);line(bank,night?"#87adbb":"#c6e2d4",1.2);}}
 for(const x of xs){if(seoul)road([[x,16],[x,143]],x===51?15:7,x===51);else{road([[x,0],[x,68]],x===51?15:7,x===51);road([[x,82],[x,143]],x===51?15:7,x===51);}}
 for(const y of ys){if(seoul&&y===-4)continue;road([[-32,y],[12,y],[51,y],[94,y],[140,y]],y===56?15:7,y===56);}
 const boulevard=shore.map(([x,y])=>[x,y+4]);road(boulevard,9,true);
 // Bridge decks, piers, rails and cables.
 for(const x of seoul?[12,51,94]:baBridges){const start=seoul?-33:67,end=seoul?17:83;const a=P(x,start),b=P(x,end);line([a,b],night?"#18212e":"#796f60",18);line([a,b],tone("#d2c7a9"),14);line([a,b],tone("#51585a"),11);line([a,b],tone("#e0c58e"),.8,[5,5]);for(const y of [start+(end-start)*.28,start+(end-start)*.72]){const [px,py]=P(x,y);line([[px-6,py+2],[px-6,py-26],[px+6,py-26],[px+6,py+2]],tone(seoul?"#bcb4a3":"#a96045"),2.6);line([[px-6,py-26],a],tone("#c3b39a"),.7);line([[px+6,py-26],b],tone("#c3b39a"),.7);}}
 if(seoul)for(let n=0;n<21;n++)building(-36+n*8,-30+random(n,24)*7,5+random(n,1)*2,5,20+random(n,3)*53,"tower",n+300);
 // Real named lots override background blocks without changing saved coordinates.
 for(const p of known){if(openKinds.has(p.kind)){if(p.kind==="park")for(let i=0;i<10;i++)tree(p.x+(random(i,p.x)-.5)*9,p.y+(random(i,p.y)-.5)*7,.8+random(i,p.x,p.y)*.6,i);if(p.kind==="marina"){const a=P(p.x,p.y),b=P(p.x,p.y-4);line([a,b],tone("#ab8c69"),5);for(let i=0;i<4;i++){const [x,y]=P(p.x+i*1.6,p.y-4);ellipse(x,y,5,1.8,tone("#e3dfd0"));}}continue;}const kind=p.kind==="home"?(p.architecture==="apartment"?"apartment":"house"):["arena","club","rehearsal","recording","airport","train","bus"].includes(p.kind)?"warehouse":["hospital","university","shopping"].includes(p.kind)?"apartment":"shop",big=["arena","airport","shopping","university","hospital"].includes(p.kind),w=big?12:kind==="warehouse"?9:kind==="apartment"?8:6.5,d=big?9:kind==="warehouse"?7:6,h=p.kind==="arena"?33:kind==="apartment"?42:kind==="house"?23:22;const b=namedBuilding(p);if(b.form==="glass-tower")building(p.x-b.w/2,p.y-b.d/2,b.w,b.d,b.h*6,"tower",Math.floor(p.x*31+p.y),p);else if(p.world==="seoul"&&b.form==="residence")building(p.x-w/2,p.y-d/2,w,d,b.h*6,"apartment",Math.floor(p.x*31+p.y),p);else building(p.x-w/2,p.y-d/2,w,d,h,kind,Math.floor(p.x*31+p.y),p);}
 for(let n=0;n<52;n++){const x=xs[1+n%(xs.length-2)]+(n%2?.5:-.5),y=(seoul?18:2)+random(n,33)*(seoul?110:130);if(!seoul&&y>68&&y<82)continue;objects.push({type:"car",x,y,k:n});}
 const colors={house:["#f0dbb5","#efe4ce","#e6c6aa","#c77c63"],apartment:["#e7c7a5","#bad4cb","#daaa8d","#e9dfc7"],tower:["#8caeac","#a3c5d5","#d9c5a7","#9db8bd"],shop:["#e7b992","#9dbca7","#d19b9f","#a7b6cc"],warehouse:["#bda58c","#b98270","#a3b4b2","#d0bea8"]};
 let count=0;
 for(const o of objects.sort((a,b)=>(a.x+a.y+(a.d||0))-(b.x+b.y+(b.d||0)))){const {x,y,k}=o,[cx,cy]=P(x,y);
  if(o.type==="tree"){const z=o.size;ellipse(cx+5*z,cy+2,12*z,4*z,"#13271744");line([[cx,cy],[cx,cy-10*z]],tone("#756044"),1.6*z);const top=cy-12*z;const palette=dusk?["#395a38","#7b8040","#bd9a50"]:["#294c30","#527441","#9cb665"];for(let n=0;n<9;n++){const dx=(random(k+n,x,1)-.5)*13*z,dy=(random(k+n,y,2)-.5)*11*z,r=(3+random(k+n,x,y)*5)*z;const g=ctx.createRadialGradient(cx+dx-r*.32,top+dy-r*.42,.5,cx+dx,top+dy,r);g.addColorStop(0,tone(palette[2]));g.addColorStop(.52,tone(palette[1]));g.addColorStop(1,tone(palette[0]));ellipse(cx+dx,top+dy,r,r*.8,g);}continue;}
  if(o.type==="car"){const c=["#d7d4c8","#9f493d","#2e4c57","#bba168"][k%4];fill(plane(x,y,.85,1.9,1),tone(c));fill(plane(x+.1,y+.4,.65,.8,2),tone("#6c8991"));if(night)ellipse(cx+2,cy+1,2,.8,"#ffefba");continue;}
  const {w,d,h,kind,place}=o,seed=random(k,x,y),base=seoul?(kind==="tower"?["#668ca2","#769eae","#587889","#a6b7c4"]:["#c1c6c9","#a9b4bf","#d4d1c8","#bcc6ca"])[Math.floor(seed*4)]:colors[kind][Math.floor(seed*4)],g=plane(x,y,w,d),t=plane(x,y,w,d,h),[tx,ty]=P(x+w/2,y+d/2,h);count++;
  const cast=h*.18;fill([g[0],g[1],P(x+w+cast,y+d+cast*.32),P(x+cast,y+d+cast*.32),g[3]],night?"#09101977":"#24342d38");fill([g[1],g[2],P(x+w+.8,y+d+.8),P(x+w+.8,y)],night?"#03080b99":"#253b294d");if(place)landmarkKinds.add(place.kind);
  if(place?.kind==="arena"){forms.add("stadium");const [mx,my]=P(x+w/2,y+d/2),rx=(w+d)*2.05,ry=(w+d)*1.02;ellipse(mx+5,my+2,rx+4,ry+2,"#09131a44");ellipse(mx,my-8,rx,ry+5,tone("#52575a"));for(let level=0;level<4;level++)ellipse(mx,my-11-level*3,rx-level*.65,ry+1,tone(level%2?"#929b9e":"#6d777d"));ellipse(mx,my-h*.82,rx*.93,ry*.89,tone("#c8cbc4"));ellipse(mx,my-h*.82,rx*.7,ry*.63,tone("#53666e"));ellipse(mx,my-h*.82,rx*.58,ry*.52,tone("#929b9e"));for(let j=0;j<8;j++){const ang=j*Math.PI/4,px=mx+Math.cos(ang)*rx*.78,py=my-h*.82+Math.sin(ang)*ry*.74;ellipse(px,py,1.5,1,night?"#ffdf9b":tone("#eeeece"));}continue;}
  if(place?.kind==="airport"){forms.add("terminal");const [mx,my]=P(x+w/2,y+d/2);fill(plane(x-2,y+d*.68,w+4,d*.4),tone("#595e60"));line([P(x-1.5,y+d*.87),P(x+w+1.5,y+d*.87)],night?"#f5df9f":"#e2d6b9",.9,[4,4]);for(let i=0;i<2;i++){const px=x+w*(.35+i*.44),py=y+d*.78;line([P(px-.8,py),P(px+1.3,py)],tone("#e3e3d9"),1.2);line([P(px+.2,py-.85),P(px+.2,py+.85)],tone("#e3e3d9"),1.1);}fill(plane(x,y,w,d*.52,0),tone("#9da7aa"));fill([P(x+w,y,0),P(x+w,y+d*.52,0),P(x+w,y+d*.52,15),P(x+w,y,15)],tone("#5a7078"));fill([P(x,y+d*.52,0),P(x+w,y+d*.52,0),P(x+w,y+d*.52,15),P(x,y+d*.52,15)],tone("#7c9aa4"));fill(plane(x,y,w,d*.52,15),tone("#d5d7cc"));for(let i=1;i<8;i++)line([P(x+w*i/8,y,15.3),P(x+w*i/8,y+d*.52,15.3)],tone("#7c8c91"),.8);continue;}
  if(place?.kind==="club"){forms.add("courtyard");fill(plane(x,y,w,d,0),tone("#a18b74"));fill(plane(x+w*.32,y+d*.22,w*.54,d*.63,0),tone("#65635a"));const [mx,my]=P(x+w*.6,y+d*.52);ellipse(mx,my,4,2,tone("#d7bc97"));for(let i=0;i<5;i++){const [px,py]=P(x+w*(.38+i*.1),y+d*.82,7);ellipse(px,py,1.05,1.05,night?"#ffb86a":tone("#e5ce9c"));}const wing=(a,b,ww,dd,hh)=>{const g=plane(a,b,ww,dd),t=plane(a,b,ww,dd,hh);fill([g[1],g[2],t[2],t[1]],tone("#754d3d"));fill([g[2],g[3],t[3],t[2]],tone("#a57359"));fill(t,tone("#91958d"));};wing(x,y,w,d*.25,h);wing(x,y+d*.25,w*.29,d*.75,h*.82);continue;}

  const wall=(pts,c)=>{fill(pts,gradient(pts[0][0],pts[0][1],pts[2][0],pts[2][1],[[0,tone(shade(c,.74))],[.55,tone(c)],[1,tone(shade(c,1.14))]]),tone(shade(c,.65)),.4);ctx.save();path(pts);ctx.clip();const x0=Math.min(...pts.map(p=>p[0])),x1=Math.max(...pts.map(p=>p[0])),y0=Math.min(...pts.map(p=>p[1])),y1=Math.max(...pts.map(p=>p[1]));for(let i=0;i<Math.min(180,Math.ceil((x1-x0)*(y1-y0)/25));i++){ctx.fillStyle=i%2?"#ffffff12":"#18232116";ctx.fillRect(x0+random(k,i,25)*(x1-x0),y0+random(k,i,26)*(y1-y0),.5+random(k,i,27),.55);}ctx.restore();};
  wall([g[1],g[2],t[2],t[1]],shade(base,.77));wall([g[2],g[3],t[3],t[2]],base);fill(t,tone(shade(base,1.18)),tone(shade(base,.8)));
  if(kind==="warehouse"||kind==="shop"&&seed>.4){for(let zz=1.9;zz<h;zz+=2.4){line([P(x,y+d,zz),P(x+w,y+d,zz)],tone(shade(base,.78)),.33);line([P(x+w,y,zz),P(x+w,y+d,zz)],tone(shade(base,.65)),.32);for(let n=(Math.round(zz/2.4)%2)*.38;n<w;n+=.78)line([P(x+n,y+d,zz),P(x+n,y+d,Math.min(h,zz+2.4))],tone(shade(base,.82)),.25);}}
  forms.add(kind==="house"?"pitched-roof":kind==="tower"?"tiered-tower":kind==="warehouse"?"industrial-hall":kind==="shop"?"storefront":"terraced-residence");
  if(kind==="house"&&seed>.08){const r1=P(x+w*.43,y,h+12),r2=P(x+w*.43,y+d,h+12),roof=seed>.5?"#b96949":"#495e68";fill([t[0],t[3],r2,r1],tone(shade(roof,1.16)));fill([t[1],t[2],r2,r1],tone(shade(roof,.77)));fill([t[2],t[3],r2],tone(base));for(let z=1;z<6;z++){const a=z/6;line([P(x+w*.43*a,y,h+12*a),P(x+w*.43*a,y+d,h+12*a)],tone(shade(roof,.75)),.48);}}
  else{const roof=kind==="warehouse"?"#a4a099":seed>.5?"#aba79c":"#7c8e89";fill(plane(x+w*.08,y+d*.08,w*.84,d*.84,h+.6),tone(roof));if(kind==="warehouse"){for(let n=1;n<7;n++)line([P(x+w*n/7,y+d*.1,h+1),P(x+w*n/7,y+d*.9,h+1)],tone(shade(roof,.72)),.8);}else{fill(plane(x+w*.22,y+d*.18,w*.28,d*.26,h+3),tone("#bdb9aa"));fill(plane(x+w*.64,y+d*.56,w*.15,d*.19,h+2),tone("#6c7777"));}}
  const tall=kind==="tower",step=tall?6:8,cols=Math.max(1,Math.floor(w/(tall?1.1:1.7))),rows=Math.max(1,Math.floor(d/1.5));
  const window=(pts,n)=>{const lit=(night||dusk)&&random(k,n,23)>(night?(seoul?.36:.42):.73);fill(pts,lit?(night?(seoul&&random(k,n,8)>.76?"#b7d5ff":"#ffcd83"):"#e5b67b"):tone(tall?"#496d79":"#4c605e"),tone("#b7b6a6"),.23);if(lit&&night){const [px,py]=pts[2];ellipse(px,py,1.8,1,"#ffc27824");}line([pts[2],pts[3]],tone("#d1c6ae"),.28);};
  for(let z=5;z<h-3;z+=step){for(let n=0;n<cols;n++){const a=x+(n+.2)*w/cols,b=a+w/cols*.57;window([P(a,y+d,z),P(b,y+d,z),P(b,y+d,z+3.4),P(a,y+d,z+3.4)],z*13+n);}for(let n=0;n<rows;n++){const a=y+(n+.23)*d/rows,b=a+d/rows*.54;window([P(x+w,a,z),P(x+w,b,z),P(x+w,b,z+3.4),P(x+w,a,z+3.4)],z*17+n+50);}line([P(x,y+d,z-1),P(x+w,y+d,z-1)],tone(shade(base,.76)),.35);}
  // Independent projected architectural meshes, rather than painted-on facade details.
  const solid=(a,b,ww,dd,bottom,top,color)=>{const lo=plane(a,b,ww,dd,bottom),hi=plane(a,b,ww,dd,top);wall([lo[1],lo[2],hi[2],hi[1]],shade(color,.72));wall([lo[2],lo[3],hi[3],hi[2]],color);fill(hi,tone(shade(color,1.17)),tone(shade(color,.78)),.55);};
  const rail=(a,b,ww,dd,z)=>{const q=plane(a,b,ww,dd,z+3);line([q[1],q[2],q[3]],tone("#536364"),.8);for(const [px,py] of [[a,b+dd],[a+ww/2,b+dd],[a+ww,b+dd],[a+ww,b]])line([P(px,py,z),P(px,py,z+3)],tone("#536364"),.65);};
  if(kind==="tower"){
   const roof=h+.6,ww=w*.72,dd=d*.67,a=x+(w-ww)/2,b=y+(d-dd)/2,extra=10+seed*17;solid(a,b,ww,dd,roof,roof+extra,base);solid(a+ww*.2,b+dd*.2,ww*.6,dd*.6,roof+extra,roof+extra+5,shade(base,.9));rail(x+.1,y+.1,w-.2,d-.2,roof);
   for(let n=1;n<5;n++)line([P(a+ww*n/5,b+dd,roof+1),P(a+ww*n/5,b+dd,roof+extra-1)],tone("#496975"),1.1);
   if(seed>.52){line([P(a+ww*.5,b+dd*.5,roof+extra+5),P(a+ww*.5,b+dd*.5,roof+extra+17)],tone("#68797c"),1.2);ellipse(...P(a+ww*.5,b+dd*.5,roof+extra+17),1.4,1.4,night?"#f9ac76":tone("#b55345"));}
  }
  if(kind==="apartment"){
   for(let z=11;z<h-4;z+=13){const a=x+w*.13,ww=w*.74;solid(a,y+d-.12,ww,1.25,z-.5,z,"#d0c3a8");rail(a,y+d,ww,1.12,z);if(seed>.35){const [px,py]=P(a+ww*.83,y+d+.7,z+2.1);ellipse(px,py,2.2,2.5,tone("#65915b"));}}
   solid(x+w*.24,y+d*.19,w*.48,d*.4,h+.5,h+6,shade(base,.91));fill(plane(x+w*.08,y+d*.7,w*.82,d*.22,h+.9),tone("#9bad7c"));rail(x+.12,y+.12,w-.24,d-.24,h+.5);
  }
  if(kind==="house"){
   solid(x+w*.69,y+d*.25,w*.16,d*.18,h+4,h+15,"#a86450");const a=x+w*.34;solid(a,y+d-.08,w*.35,1.6,0,2,"#d3c6a9");line([P(a,y+d+1.5,9),P(a+w*.35,y+d+1.5,9)],tone("#f0d5b0"),2.7);for(const px of [a,a+w*.35])line([P(px,y+d+1.5,2),P(px,y+d+1.5,9)],tone("#e7d1b4"),1.5);fill([P(a+w*.1,y+d,2),P(a+w*.26,y+d,2),P(a+w*.26,y+d,9),P(a+w*.1,y+d,9)],tone("#576763"));
  }
  if(kind==="warehouse"){
   const levels=place?.kind==="recording"||place?.kind==="rehearsal"?3:2;for(let n=0;n<levels;n++){const a=x+w*(n+.12)/levels,ww=w*.7/levels,b=y+d*.16,dd=d*.68;const ridge=[P(a,b,h+.6),P(a+ww*.5,b,h+6),P(a+ww,b,h+.6),P(a+ww,b+dd,h+.6),P(a+ww*.5,b+dd,h+6),P(a,b+dd,h+.6)];fill([ridge[0],ridge[1],ridge[4],ridge[5]],tone("#c8c5b5"));fill([ridge[1],ridge[2],ridge[3],ridge[4]],tone("#8c9b99"));fill([ridge[5],ridge[4],ridge[3]],tone("#aab0a6"));}
   const a=x+w*.35;fill([P(a,y+d,1),P(a+w*.36,y+d,1),P(a+w*.36,y+d,9),P(a,y+d,9)],tone("#5c6c6e"));for(let z=2;z<9;z+=1.4)line([P(a,y+d,z),P(a+w*.36,y+d,z)],tone("#a2a8a3"),.55);
  }
  if(kind==="shop"){const accent=seed>.5?"#a75d50":"#40877e";fill([P(x,y+d,9),P(x+w,y+d,9),P(x+w,y+d+1.6,6),P(x,y+d+1.6,6)],tone(accent));for(let n=0;n<6;n+=2)fill([P(x+w*n/6,y+d,9.05),P(x+w*(n+1)/6,y+d,9.05),P(x+w*(n+1)/6,y+d+1.6,6.05),P(x+w*n/6,y+d+1.6,6.05)],tone("#ead7b4"));for(let n=0;n<3;n++){const a=x+w*(n+.12)/3,b=a+w*.72/3;fill([P(a,y+d,1),P(b,y+d,1),P(b,y+d,6),P(a,y+d,6)],tone("#58777a"));line([P(a,y+d,1),P(b,y+d,6)],tone("#b0c8c5"),.55);}}
  if(place&&["gallery","museum","art","university","hospital","hotel","office","recording","rehearsal","studio","venue","theater","theatre","shopping","cafe","restaurant","tattoo"].includes(place.kind)){
   forms.add("civic-landmark");const a=x+w*.12,ww=w*.76;solid(a,y+d-.12,ww,1.15,0,1.5,"#d4c7ab");solid(a,y+d-.1,ww,1.3,9,10.8,"#e7d4b1");for(let n=0;n<4;n++){const px=a+ww*n/3;line([P(px,y+d+1.05,1.5),P(px,y+d+1.05,9)],tone("#f0dfc5"),1.7);}const [px,py]=P(x+w*.5,y+d+.03,12.8);ctx.font="600 5px sans-serif";ctx.textAlign="center";ctx.fillStyle=night?"#ffe6af":tone("#293f43");ctx.fillText(String(place.name||"").slice(0,24),px,py);
  }
  if(place?.kind==="arena"){fill(plane(x+w*.12,y+d*.12,w*.76,d*.76,h+1),tone("#475764"));line([P(x+w*.15,y+d*.2,h+2),P(x+w*.85,y+d*.2,h+2)],tone("#d1b79c"),1.5);}
  if(place?.kind==="club"){fill(plane(x+w*.22,y+d*.22,w*.55,d*.54,h+1),tone("#8b6654"));ellipse(tx,ty,3,1,night?"#ffc27e":tone("#cbb39a"));}
  if(place?.rooms?.some(room=>/balcony|balc[oó]n/i.test(room))){const l=x+w*.12,rr=x+w*.88,z=h*.57;fill([P(l,y+d,z),P(rr,y+d,z),P(rr,y+d+1.5,z),P(l,y+d+1.5,z)],tone("#c6b69c"));for(let n=0;n<=6;n++){const a=l+(rr-l)*n/6;line([P(a,y+d+1.5,z),P(a,y+d+1.5,z+3)],tone("#434f51"),.8);}line([P(l,y+d+1.5,z+3),P(rr,y+d+1.5,z+3)],tone("#434f51"),1.1);}
 }
 // Small boats and wakes along the fictional shore.
 for(let i=0;i<5;i++){const x=-4+i*24,y=seoul?-12-random(i,2)*8:-18-random(i,2)*8,[px,py]=P(x,y);line([[px-15,py+3],[px-5,py+1]],night?"#90a9b344":"#c0ded58a",.9);ellipse(px,py,6.5,2.1,tone("#e6d9c1"));ellipse(px+1,py-1,3,1.4,tone("#899b9e"));}
 if(dusk||night){const glow=ctx.createRadialGradient(dusk?860:500,20,20,500,310,650);glow.addColorStop(0,dusk?"#ffb47633":"#6688b022");glow.addColorStop(1,night?"#060c2040":"#492e2520");ctx.fillStyle=glow;ctx.fillRect(0,0,1000,600);}
 canvas.dataset.buildings=String(count);canvas.dataset.forms=[...forms].sort().join(",");canvas.dataset.landmarks=[...landmarkKinds].sort().join(",");canvas.dataset.ready="true";return canvas;
}
