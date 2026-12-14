export function attachMapCamera(frame, map, camera) {
  const {width:mapWidth,height:mapHeight} = map.viewBox.baseVal;
  let drag;
  let ignoreClick = false;
  let viewport;
  let flight;

  function stopFlight() {
    if (!flight) return;
    cancelAnimationFrame(flight.frame);
    const resolve = flight.resolve;
    flight = null;
    resolve();
    return true;
  }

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
    stopFlight();
    camera.manual = (camera.manual ?? 0)+1;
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
      stopFlight();
      camera.manual = (camera.manual ?? 0)+1;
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

  function focus([x,y], duration=370) {
    stopFlight();
    if (!viewport) return Promise.resolve();
    const start = {...camera};
    const target = {x:x/mapWidth,y:y/mapHeight,scale:Math.max(camera.scale,viewport.cover*1.24)};
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) duration = 0;
    if (!duration) {
      Object.assign(camera,target);
      draw();
      return Promise.resolve();
    }
    return new Promise(resolve=>{
      const began = performance.now();
      function tick(now) {
        const progress = Math.min(1,(now-began)/duration);
        const eased = progress*progress*(3-2*progress);
        for (const key of ["x","y","scale"]) camera[key] = start[key]+(target[key]-start[key])*eased;
        draw();
        if (progress<1) flight.frame = requestAnimationFrame(tick);
        else stopFlight();
      }
      flight = {resolve,frame:requestAnimationFrame(tick)};
    });
  }

  function detach() {
    stopFlight();
    resize.disconnect();
    document.removeEventListener("wheel",wheel,true);
  }
  return {focus,stopFlight,detach};
}
