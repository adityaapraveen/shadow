"use strict";
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = document.getElementById("tide");
  // Shade once, then drift the texture using a compositor transform.
  const ctx = canvas.getContext("2d");
  const {width:w,height:h} = canvas;
  let seed = 20;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i=0;i<700;i++) {
    ctx.fillStyle = "rgba(181,212,255," + rand()*.5 + ")";
    ctx.fillRect(rand()*w,rand()*h,1.7,1.7);
  }
  for(let k=0;k<3;k++) {
    for(let j=0;j<360;j++) {
      const t=j/360;
      ctx.beginPath();
      for(let x=0;x<=w;x+=5) {
        const u=x/w;
        const y=h*(.91 - .54*u + .12*Math.sin(u*8.4 + k*.92 + t*1.6)
          + .082*Math.cos(10*u+1.8+k*.45) + (k-1)*.105 + t*.38);
        ctx.lineTo(x,y);
      }
      const shine = Math.pow(1-t,5);
      ctx.strokeStyle = 'rgba('+ Math.floor(36+132*shine) +','+Math.floor(80+145*shine)+',255,'+
        ((.020+shine*.21)*(j%5===0?2:1)*(.65+rand()*.7))+')';
      ctx.lineWidth = j%5===0?1.1:2.8;
      ctx.stroke();
    }
  }

  const observer = new IntersectionObserver(items => {
    for(const item of items) if(item.isIntersecting) {
      item.target.classList.add("visible");
      observer.unobserve(item.target);
    }
  },{threshold:.08});
  document.querySelectorAll(".enter").forEach(node => observer.observe(node));
})();
