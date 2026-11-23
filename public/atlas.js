// Orthographic network illustration. All coordinates are illustrative.
const canvas = document.getElementById('atlas');
const ctx = canvas.getContext('2d');
const lands = [
 [[-168,67],[-143,72],[-122,70],[-95,75],[-59,53],[-81,26],[-97,20],[-110,25],[-127,48]],
 [[-79,11],[-51,5],[-35,-8],[-48,-30],[-70,-55],[-77,-19]],
 [[-53,60],[-24,72],[-27,82],[-54,83],[-66,72]],
 [[-10,36],[-8,51],[12,57],[22,71],[38,67],[65,73],[107,76],[163,66],[179,58],[144,44],[128,34],[111,20],[104,8],[97,21],[77,7],[65,24],[53,26],[48,13],[36,30],[27,38],[16,40]],
 [[-17,31],[9,37],[30,31],[34,14],[51,11],[41,-9],[29,-35],[17,-32],[10,-9],[-9,4],[-16,15]],
 [[112,-22],[129,-12],[142,-11],[153,-27],[147,-39],[119,-34]],[[44,-12],[50,-15],[47,-26],[44,-24]]
];
function inside(x,y,poly){
  let hit=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [a,b]=poly[i],[c,d]=poly[j];
    if ((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) hit=!hit;
  }
  return hit;
}
function draw(){
  const {width:w,height:h}=canvas.getBoundingClientRect(); if(!w||!h||!ctx)return;
  const dpr=Math.min(devicePixelRatio||1,2); canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.scale(dpr,dpr);
  const radius=Math.min(w*.47, h*.77), cx=w*.65,cy=h*.59,deg=Math.PI/180, tilt=23*deg;
  function project(lon,lat){const a=(lon-45)*deg,b=lat*deg,u=Math.cos(b);
    return [cx+radius*u*Math.sin(a),cy-radius*(Math.sin(b)*Math.cos(tilt)-u*Math.cos(a)*Math.sin(tilt)),u*Math.cos(a)*Math.cos(tilt)+Math.sin(b)*Math.sin(tilt)];}
  ctx.beginPath();ctx.arc(cx,cy,radius,0,2*Math.PI);
  const fill=ctx.createRadialGradient(cx-radius*.23,cy-radius*.45,0,cx,cy,radius);
  fill.addColorStop(0,'#545094');fill.addColorStop(.8,'#2c305b');fill.addColorStop(1,'#363665');ctx.fillStyle=fill;ctx.fill();
  for(let lat=-87;lat<89;lat+=2.25){
    const inc=2.25/Math.max(.08,Math.cos(lat*deg));
    for(let lon=-180;lon<180;lon+=inc){const [x,y,z]=project(lon,lat);if(z<=0)continue;
      const land=lands.some(p=>inside(lon,lat,p));
      ctx.fillStyle=land?'rgba(188,181,255,'+(.5+.44*z)+')':'rgba(139,152,211,.32)';
      ctx.beginPath();ctx.arc(x,y,land?1.2:.68,0,Math.PI*2);ctx.fill();
    }
  }
  function route(a,b,lift,color){
    const [x,y]=project(...a),[u,v]=project(...b);ctx.strokeStyle=color;ctx.lineWidth=1.35;
    ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo((x+u)/2,(y+v)/2-lift,u,v);ctx.stroke();
    for(const [p,q] of [[x,y],[u,v]]){ctx.fillStyle='#d5f6ff';ctx.beginPath();ctx.arc(p,q,2.8,0,2*Math.PI);ctx.fill();
      ctx.strokeStyle='rgba(200,226,255,.48)';ctx.beginPath();ctx.arc(p,q,6.5,0,2*Math.PI);ctx.stroke();}
  }
  route([-4,49],[99,24],radius*.52,'#c3b7ff');route([99,24],[28,-22],radius*.31,'#8ee1df');route([-4,49],[31,15],radius*.24,'#a9aeff');
}
new ResizeObserver(draw).observe(canvas);
