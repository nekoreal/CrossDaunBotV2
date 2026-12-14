export function attachMapCamera(frame, map, camera) {
  const {width:mapWidth,height:mapHeight} = map.viewBox.baseVal;
  let drag;
  let ignoreClick = false;
  let viewport;

  function draw() {
    const width = frame.clientWidth;
    const height = frame.clientHeight;
    if (!width || !height) return;
    const fit = Math.min(width/mapWidth,height/mapHeight);
    const cover = Math.max(width/mapWidth,height/mapHeight)/fit;
    camera.scale ??= cover;
    const scale = fit*camera.scale;
    const worldWidth = width/scale;
    const worldHeight = height/scale;
    const limit = (center, size, total) => size>=total ? (total-size)/2 :
      Math.max(0,Math.min(total-size,center*total-size/2));
    const left = limit(camera.x,worldWidth,mapWidth);
    const top = limit(camera.y,worldHeight,mapHeight);
    camera.x = (left+worldWidth/2)/mapWidth;
    camera.y = (top+worldHeight/2)/mapHeight;
    viewport = {left,top,scale,cover};
    frame.classList.toggle("zoomed",worldWidth<mapWidth || worldHeight<mapHeight);
    map.setAttribute("viewBox",`${left} ${top} ${worldWidth} ${worldHeight}`);
  }

  function wheel(event) {
    if (!viewport || !frame.contains(event.target) || !event.deltaY) return;
    event.preventDefault();
    const delta = event.deltaY*(event.deltaMode===1 ? 16 : event.deltaMode===2 ? frame.clientHeight : 1);
    const step = Math.max(-180,Math.min(180,delta));
    const next = Math.max(1,Math.min(Math.max(4,viewport.cover*2),camera.scale*Math.exp(-step*.002)));
    if (next===camera.scale) return;
    const bounds = frame.getBoundingClientRect();
    const x = event.clientX-bounds.left, y = event.clientY-bounds.top;
    const nextScale = viewport.scale*next/camera.scale;
    camera.x = (viewport.left+x/viewport.scale+(bounds.width/2-x)/nextScale)/mapWidth;
    camera.y = (viewport.top+y/viewport.scale+(bounds.height/2-y)/nextScale)/mapHeight;
    camera.scale = next;
    draw();
  }

  draw();
  const resize = new ResizeObserver(draw);
  resize.observe(frame);
  document.addEventListener("wheel",wheel,{passive:false,capture:true});

  frame.addEventListener("pointerdown",event=>{
    if (!event.isPrimary || event.button!==0) return;
    ignoreClick = false;
    if (!frame.classList.contains("zoomed")) return;
    drag = {
      pointer:event.pointerId,x:event.clientX,y:event.clientY,
      centerX:camera.x,centerY:camera.y,scale:viewport.scale,moved:false,
    };
  });
  frame.addEventListener("pointermove",event=>{
    if (drag?.pointer!==event.pointerId) return;
    const x = event.clientX-drag.x, y = event.clientY-drag.y;
    if (!drag.moved && Math.hypot(x,y)<5) return;
    if (!drag.moved) {
      frame.setPointerCapture(event.pointerId);
      drag.moved = true;
      frame.classList.add("panning");
    }
    camera.x = drag.centerX-x/(drag.scale*mapWidth);
    camera.y = drag.centerY-y/(drag.scale*mapHeight);
    draw();
  });
  for (const type of ["pointerup","pointercancel","lostpointercapture","pointerleave"]) {
    frame.addEventListener(type,event=>{
      if (drag?.pointer!==event.pointerId || (type==="pointerleave" && drag.moved)) return;
      ignoreClick = drag.moved;
      drag = undefined;
      frame.classList.remove("panning");
    });
  }
  frame.addEventListener("click",event=>{
    if (!ignoreClick || event.detail===0) return;
    ignoreClick = false;
    event.stopPropagation();
  },true);

  return ()=>{
    resize.disconnect();
    document.removeEventListener("wheel",wheel,true);
  };
}
