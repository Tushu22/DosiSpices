// Apply the palette before the stylesheet loads, including on the sign-in page.
{
  const key='dosi.inventory.theme'
  const system=window.matchMedia('(prefers-color-scheme: dark)')
  let choice
  try{choice=localStorage.getItem(key)}catch{}
  function apply(){
    const dark=choice==='dark'||(choice!=='light'&&(document.documentElement.dataset.bundled==='true'||system.matches))
    document.documentElement.dataset.theme=dark?'dark':'light'
    document.querySelector('meta[name="theme-color"]').content=dark?'#171614':'#faf9f6'
  }
  apply()
  system.addEventListener('change',apply)
  document.addEventListener('click',event=>{
    if(!event.target.closest('[data-theme-toggle]')) return
    choice=document.documentElement.dataset.theme==='dark'?'light':'dark'
    try{localStorage.setItem(key,choice)}catch{}
    apply()
  })
}
