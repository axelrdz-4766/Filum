// Una preferencia local sólo puede reducir el movimiento solicitado por el sistema.
const sistema=matchMedia("(prefers-reduced-motion: reduce)");
const clave="filum.movimiento.reducido";
let local=false;
try{local=localStorage.getItem(clave)==="1";}catch{}
export const reducir=()=>local || sistema.matches;
function publicar(){
  document.documentElement.toggleAttribute("data-reducir",reducir());
  window.dispatchEvent(new Event("filum-movimiento"));
}
export function configurarMovimiento(control:HTMLInputElement) {
  control.checked=local;
  control.onchange=()=>{
    local=control.checked;
    try{localStorage.setItem(clave,local?"1":"0");}catch{}
    publicar();
  };
  sistema.addEventListener("change",publicar);
  publicar();
}

const animaciones=new WeakMap<Element,AbortController>();
export function enfocar(zona:Element, destino:{top:number;left:number}, duracion=280){
  animaciones.get(zona)?.abort();
  const x=zona.scrollLeft,y=zona.scrollTop;
  if(duracion === 0 || reducir() || Math.hypot(destino.left-x,destino.top-y)<24){
    zona.scrollTo(destino);
    return;
  }
  const control=new AbortController();
  animaciones.set(zona,control);
  const inicio=performance.now();
  let raf=0;
  const cancelar=()=>control.abort();
  for(const tipo of ["wheel","pointerdown","keydown","filum-movimiento"])
    window.addEventListener(tipo,cancelar,{capture:true,passive:true,signal:control.signal});
  control.signal.addEventListener("abort",()=>{cancelAnimationFrame(raf);animaciones.delete(zona);});
  function pintar(t:number){
    if(!zona.isConnected){cancelar();return;}
    const u=Math.min(1,Math.max(0,(t-inicio)/duracion));
    const k=1-(1-u)**3;
    zona.scrollTo(x+(destino.left-x)*k,y+(destino.top-y)*k);
    // El evento nativo de scroll se entrega en el siguiente fotograma.
    zona.dispatchEvent(new Event("filum-encuadre"));
    if(u===1)cancelar();
    else raf=requestAnimationFrame(pintar);
  }
  raf=requestAnimationFrame(pintar);
}
