export function backdrop(event) {
  const dialog = event.currentTarget;
  if (event.target !== dialog) return;
  const {left,right,top,bottom} = dialog.getBoundingClientRect();
  const {clientX:x,clientY:y} = event;
  if (x<left || x>right || y<top || y>bottom)
    dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
}
