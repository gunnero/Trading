// WebKit can retain large canvas buffers across page switches. Suspend sizing
// while hidden, coalesce layout events, and release buffers on real unmount.
export function watchChartSurface(node,chart){
  let frame;
  function resize(){
    cancelAnimationFrame(frame);
    if(document.hidden)return;
    frame=requestAnimationFrame(()=>{
      if(document.hidden||chart.isDisposed())return;
      const width=node.clientWidth,height=node.clientHeight;
      if(width&&height&&(width!==chart.getWidth()||height!==chart.getHeight()))chart.resize();
    });
  }
  const observer=new ResizeObserver(resize);
  observer.observe(node);
  document.addEventListener('visibilitychange',resize);
  return ()=>{
    observer.disconnect();
    document.removeEventListener('visibilitychange',resize);
    cancelAnimationFrame(frame);
    const layers=node.querySelectorAll('canvas');
    chart.dispose();
    for(const canvas of layers){canvas.width=0;canvas.height=0;}
  };
}
