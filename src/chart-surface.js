// WebKit can retain large canvas buffers across page switches. Suspend sizing
// while hidden, coalesce layout events, and release buffers on real unmount.
export function watchChartSurface(node,chart){
  let frame,frozen=false,restore=false;
  function resize(){
    cancelAnimationFrame(frame);
    if(frozen||document.hidden)return;
    frame=requestAnimationFrame(()=>{
      if(frozen||document.hidden||chart.isDisposed())return;
      const width=node.clientWidth,height=node.clientHeight;
      if(width&&height&&(restore||width!==chart.getWidth()||height!==chart.getHeight())){
        restore=false;
        chart.resize();
      }
    });
  }
  // Restoring from the page cache can leave a suspended canvas at its
  // previous CSS size without firing a resize or visibility change.
  function hide(event){
    if(event.persisted){frozen=true;cancelAnimationFrame(frame);}
  }
  function show(event){
    if(!event.persisted)return;
    frozen=false;
    restore=true;
    resize();
  }
  window.addEventListener('pagehide',hide);
  window.addEventListener('pageshow',show);
  const observer=new ResizeObserver(resize);
  observer.observe(node);
  document.addEventListener('visibilitychange',resize);
  return ()=>{
    observer.disconnect();
    window.removeEventListener('pagehide',hide);
    window.removeEventListener('pageshow',show);
    document.removeEventListener('visibilitychange',resize);
    cancelAnimationFrame(frame);
    const layers=node.querySelectorAll('canvas');
    chart.dispose();
    for(const canvas of layers){canvas.width=0;canvas.height=0;}
  };
}
