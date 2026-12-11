/* CamMaster: local document workspace. All source pixels stay in the browser. */
const ScannerApp = (() => {
  const state = {screen:'upload',pages:[],editingIndex:-1,currentFilter:'magicpro',adjustments:{brightness:0,contrast:0,sharpness:0,saturation:0},applyToAll:true};
  const $ = id => document.getElementById(id);
  const copy = value => JSON.parse(JSON.stringify(value));
  let cropEditor, autoCropEditor, autoTask=null, busy=false, importing=false, previewRevision=0, zoom=1, focusBeforeEditor;
  let sortable, pageDragging=false;
  const thumbnailJobs=new Map();
  let thumbnailTask=null;
  const MAX_IMAGE_PX=16_000_000;
  /* Phones work like a scanning app: every new photo opens on the crop step
     (the found page edges with their handles, Left / Right / All / Next),
     then the filter step with a strip of filter previews. */
  const isPhone=()=>!!(window.matchMedia&&matchMedia('(max-width:600px)').matches);
  const review=new Set();let batchFirst=null;
  const filterIcons = {
    original:'▤', enhance:'<svg viewBox="0 0 40 40" fill="none"><path d="M5 32 18 7q2-3 4 0l13 25q1 3-3 3H8q-4 0-3-3" fill="currentColor"/><path d="m27 8 9 18q2 3 0 6h-5L22 14" fill="currentColor" opacity=".4"/></svg>',
    magicpro:'<span style="font-style:italic;font-weight:800">A<span style="font-size:24px">✦</span></span>',lighten:'<span style="color:#ffb800">☀</span>',
    noshadow:'<span style="color:#999">▧<small style="color:#fa7758">⊘</small></span>',bw:'<span style="color:black;letter-spacing:-14px;padding-right:14px">●<span style="color:white">●</span></span>',eco:'<span style="color:#333;letter-spacing:-14px;padding-right:14px">◯<span style="color:white">●</span></span>',handwriting:'<span style="color:#0785ff">〰<small style="color:#fa7758">⊘</small></span>'
  };
  function init(){
    cropEditor=new CropEditor('cropCanvas');
    autoCropEditor=new CropEditor('scanBackgroundCanvas');
    autoCropEditor.silent=true;
    _bindUploadZone(); _bindWorkspace(); _bindExportControls();
    showScreen('upload');
    if(typeof consumePendingFiles==='function'){const pending=consumePendingFiles();if(pending?.length)handleFiles(pending);}
    window.addEventListener('resize',_fitCrop);
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(state.screen==='crop')requestAnimationFrame(_fitCrop);}).observe($('screen-crop'));
    if(window.ScanProcessor?.available)ScanProcessor.warmup().then(()=>{const status=$('cvStatus');if(status){status.textContent='✓ Background scanner ready';status.className='cv-badge ready';}}).catch(error=>console.warn('Document worker warmup:',error));
    else if(window.loadScriptOnce)window.loadScriptOnce('/vendor/opencv/opencv.js').then(onOpenCvReady).catch(error=>console.warn('Scanner fallback:',error));
    window.ScanRenderer?.warmup().catch(error=>console.warn('Filter worker warmup:',error));
  }
  function _openEditor(){
    if($('scanEditor').hidden){focusBeforeEditor=document.activeElement;$('scanEditor').hidden=false;$('scanBackdrop').hidden=false;_lockPage(true);$('scanClose').focus({focusVisible:false});}
  }
  function _closeEditor(){
    if(busy){toast('Please wait for the current page to finish.','warning');return;}
    _saveCurrent();$('scanEditor').hidden=true;$('scanBackdrop').hidden=true;_lockPage(false);
    $('resumeEditor').hidden=!state.pages.length;focusBeforeEditor?.focus();
  }
  function showScreen(name){
    if(name==='pages'){if(state.pages.length)_editPage(Math.max(0,state.editingIndex));else showScreen('upload');return;}
    state.screen=name;
    if(name==='upload'){$('screen-upload').classList.add('active');return;}
    _openEditor();$('scanEditor').dataset.mode=name;
    $('scanTools').inert=name==='crop';
    for(const s of ['crop','filter','export'])$('screen-'+s)?.classList.toggle('active',s===name);
    $('scanCropOptions').hidden=name!=='crop';$('scanCropToggle').setAttribute('aria-pressed',String(name==='crop'));
    const actions=name==='crop'?$('scanCropOptions'):$('scanEditorFooter');
    actions.append($('scanCancelCrop'),$('scanConfirm'));
    $('scanConfirm').textContent=name==='crop'?'Apply':name==='export'?'Back to Editor':'Confirm';
    $('scanCancelCrop').hidden=name!=='crop';$('scanOriginalImages').hidden=name==='crop'||name==='export';
    $('scanPreviewStatus').hidden=name!=='filter';$('scanZoom').hidden=name!=='filter';
    $('scanEditorTitle').textContent=name==='export'?'Export Documents':name==='crop'?(isPhone()?'Crop':'Adjust Crop'):(isPhone()?'Filters':'Import Images');
    $('scanEditor').classList.remove('show-more');if(name!=='filter'){$('scanEditor').classList.remove('is-detecting');$('screen-filter').classList.remove('is-detecting');}
    if(name==='crop')requestAnimationFrame(_fitCrop);
  }
  function _bindUploadZone(){
    const zone=$('uploadZone'),input=$('fileInputScanner'),pdf=$('fileInputPdfScan');
    for(const ev of ['dragenter','dragover'])zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.add('drag-over');});
    for(const ev of ['dragleave','drop'])zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.remove('drag-over');});
    zone.addEventListener('drop',e=>handleFiles([...e.dataTransfer.files]));
    zone.addEventListener('click',()=>input.click());zone.addEventListener('keydown',e=>{if(e.target===zone&&(e.key==='Enter'||e.key===' ')){e.preventDefault();input.click();}});
    for(const picker of [input,pdf,$('fileInputCamera')].filter(Boolean))picker.addEventListener('change',e=>{handleFiles([...e.target.files]);picker.value='';});
    $('resumeEditor').onclick=()=>_editPage(Math.max(0,state.editingIndex));
    _bindHome(input);
    // Fetch the corner-detection models as soon as the visitor shows intent to
    // scan (the file picker is open for a few seconds), not for every reader.
    const preload=()=>window.ScanProcessor?.preloadModels?.();
    for(const ev of ['pointerdown','dragenter','focusin','touchstart'])zone.addEventListener(ev,preload,{once:true,passive:true});
    // Visitors on the scanner page are here to scan: start fetching and
    // compiling the models once the page is idle, so the first auto-crop
    // does not wait for the download.
    const idle=window.requestIdleCallback||(f=>setTimeout(f,1200));
    if(document.readyState==='complete')idle(preload,{timeout:2500});else window.addEventListener('load',()=>idle(preload,{timeout:2500}),{once:true});
  }
  // CamMaster home: ID card mode, the phone search field, the install card.
  function _bindHome(input){
    $('cmIdCard')?.addEventListener('click',()=>{
      const sel=$('pdfLayout');if(sel)sel.value='id2';
      toast('ID card: add a photo of the front and one of the back. The PDF puts both on one page.','info',6000);
      input.click();
    });
    // the camera button in the phone tab bar opens the camera right here
    document.querySelector('.cm-tabbar .mob-nav-fab')?.addEventListener('click',e=>{
      const cam=$('fileInputCamera');if(!cam||!$('scanEditor').hidden)return;e.preventDefault();cam.click();
    });
    // ID Card picked on the home page: same front+back layout, the photos are added here
    if(location.hash==='#idcard'){const sel=$('pdfLayout');if(sel)sel.value='id2';toast('ID card: add a photo of the front and one of the back. The PDF puts both on one page.','info',6000);}
  }
  async function _loadFile(file){
    const url=URL.createObjectURL(file);
    try{return await new Promise((resolve,reject)=>{const img=new Image();img.decoding='async';img.onload=()=>{const decoded=typeof img.decode==='function'?img.decode():Promise.resolve();decoded.then(()=>resolve(img),reject);};img.onerror=()=>reject(new Error('Image could not be read'));img.src=url;});}
    finally{URL.revokeObjectURL(url);}
  }
  async function _imageFromBlob(blob){return _loadFile(blob);}
  function _limitImage(img){
    const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;if(w*h<=MAX_IMAGE_PX)return img;
    const s=Math.sqrt(MAX_IMAGE_PX/(w*h)),c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(h*s);c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c;
  }
  async function handleFiles(files){
    if(importing){toast('Please let these images finish loading, then add more.','warning');return;}
    if(busy||!files.length)return;
    if(lastRemoved){_finalizeRemoval();$('toast')?.querySelector('.toast-undo')&&$('toast').classList.remove('show');}
    _saveCurrent();_openEditor();showScreen('filter');importing=true;const start=state.pages.length,failures=[];
    const settings={filter:state.currentFilter,adjustments:{...state.adjustments}};
    $('scanImportStatus').textContent='Reading images…';
    _updateAutoStatus();
    try{
      for(let i=0;i<files.length;i++){
        const f=files[i];$('scanImportStatus').textContent=`Reading ${i+1} / ${files.length}`;
        try{
          if(f.type==='application/pdf'||/\.pdf$/i.test(f.name)){
            if(typeof pdfjsLib==='undefined')throw new Error('PDF engine is still loading');
            const owner=await ScanPdf.open(f);
            try{for(let n=1;n<=owner.document.numPages;n++){
              $('scanImportStatus').textContent=`Reading PDF page ${n} / ${owner.document.numPages}`;
              const preview=await ScanPdf.preview(owner,n);owner.refs++;
              await _importImage(preview.image,settings,`${f.name} — page ${n}`,{pdfSource:{owner,number:n},sourceOperations:[],autoStatus:preview.flat?'ready':'pending'});
            }}finally{if(owner.refs)await owner.document.cleanup();else await owner.document.destroy();}
          }else if(f.type.startsWith('image/')||/\.(jpe?g|png|webp|bmp)$/i.test(f.name)){
            await _importImage(_limitImage(await _loadFile(f)),settings,f.name);_renderPages();
          }else throw new Error('Unsupported file type');
        }catch(error){console.error('Import failed',f.name,error);failures.push(f.name);}
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }finally{importing=false;_updateAutoStatus();_queueAutoCrops();}
    if(state.editingIndex<0&&state.pages.length>start)_editPage(start);else if(!state.pages.length){_closeEditor();showScreen('upload');}
    if(failures.length)toast(`${failures.length} file(s) could not be imported. Other pages are ready.`,'error');
  }
  async function _importImage(img,settings,sourceName='',metadata={}){
    const corners=_fullCorners(img);
    state.pages.push({id:Date.now()+Math.random(),sourceName,sourceImg:img,croppedImg:img,cropCorners:copy(corners),previousCorners:copy(corners),needsCropReview:false,autoStatus:'pending',editVersion:0,filter:state.applyToAll?state.currentFilter:settings.filter,adjustments:{...(state.applyToAll?state.adjustments:settings.adjustments)},...metadata});
    if(isPhone()&&!metadata.pdfSource){if(!review.size)batchFirst=state.pages.at(-1);review.add(state.pages.at(-1));}
    _renderPages();
    if(state.editingIndex<0)_editPage(state.pages.length-1);
    // Start finding edges while the remaining files are still being read.
    _queueAutoCrops();
    // Let the first picture and new thumbnails paint before further decoding.
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
  }
  function _updateAutoStatus(){
    const pending=state.pages.filter(p=>p.autoStatus==='pending'||p.autoStatus==='processing').length;
    if(!importing)$('scanImportStatus').textContent=pending?`AI auto-crop ${state.pages.length-pending} / ${state.pages.length}`:'';
    $('scanAddImages').disabled=busy||importing;
    if(state.screen!=='crop')$('scanConfirm').disabled=busy||importing||pending>0;
  }
  function _invalidateAuto(page){page.editVersion=(page.editVersion||0)+1;page.autoStatus='manual';_updateAutoStatus();}
  function _queueAutoCrops(){
    if(autoTask||(state.screen==='crop'&&!isPhone()))return;
    autoTask=(async()=>{
      while(true){
        if(state.screen==='crop'&&!isPhone())break;
        const selected=state.pages[state.editingIndex];
        const page=selected?.autoStatus==='pending'?selected:state.pages.find(p=>p.autoStatus==='pending');
        if(!page)break;
        const source=page.sourceImg,version=page.editVersion;page.autoStatus='processing';_updateAutoStatus();
        await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
        try{
          let cropped,corners,previousCorners,needsCropReview,autoProfile=false,previewOnly=false,dewarped=false;
          if(window.ScanProcessor?.available){
            const result=await ScanProcessor.detect(source,{preview:true},()=>state.pages.includes(page)&&page.editVersion===version);
            if(!result)continue;
            cropped=result.blob?await _imageFromBlob(result.blob):source;corners=result.corners;previousCorners=result.previousCorners;needsCropReview=result.needsReview;autoProfile=result.hasPhotoPadding&&!!result.blob;previewOnly=!!result.previewOnly;dewarped=!!result.dewarped;
          }else{
            await autoCropEditor.setImageAsync(source);
            const warped=window.cvReady?await autoCropEditor.applyCrop():await autoCropEditor.perspectiveCrop();
            cropped=autoCropEditor.hasPhotoPadding&&window.rectifyScanPaperBands?window.rectifyScanPaperBands(warped):warped;corners=autoCropEditor.corners;previousCorners=autoCropEditor.legacyCorners;needsCropReview=autoCropEditor.detectionNeedsReview;
          }
          // The job owns a page object and source revision, never a page index.
          // Manual edits, rotations, deletions and reordering cannot redirect it.
          if(!state.pages.includes(page)||page.editVersion!==version||page.sourceImg!==source)continue;
          Object.assign(page,{croppedImg:cropped,cropCorners:copy(corners),previousCorners:copy(previousCorners||corners),needsCropReview:!!needsCropReview,autoProfile,previewOnly,dewarped,autoStatus:'ready'});
          if(state.screen==='filter'&&state.pages[state.editingIndex]!==page)_prefetchNeighbours(previewRevision);
        }catch(error){
          console.warn('Automatic crop unavailable; keeping this original:',error);
          if(!state.pages.includes(page)||page.editVersion!==version)continue;
          page.autoStatus='ready';page.needsCropReview=true;
        }
        if(state.pages[state.editingIndex]===page&&state.screen==='filter'&&!$('scanEditor').hidden){if(review.has(page))_reviewCrop(page);else await _editPage(state.editingIndex);}
        else _renderPages();
        _updateAutoStatus();
      }
    })().finally(()=>{autoTask=null;_updateAutoStatus();if((state.screen!=='crop'||isPhone())&&state.pages.some(p=>p.autoStatus==='pending'))_queueAutoCrops();});
  }
  function _reviewCrop(page){
    const i=state.pages.indexOf(page);review.delete(page);if(i<0||busy||$('scanEditor').hidden)return;
    _saveCurrent();state.editingIndex=i;state.currentFilter=page.filter;state.adjustments={...page.adjustments};state._currentCropped=page.croppedImg;
    $('scanSourceName').textContent=`Page ${i+1}`;
    cropEditor.img=page.sourceImg;cropEditor.rotation=0;cropEditor.pendingTransform=null;cropEditor.corners=copy(page.cropCorners);cropEditor.legacyCorners=copy(page.previousCorners||page.cropCorners);cropEditor.detectionNeedsReview=page.needsCropReview;
    _syncControls();_renderPages();_enterCrop();
  }
  // after Next: the next new photo's crop step, else the filters
  function _nextReview(){
    const next=state.pages.find(p=>review.has(p));if(!next)return false;
    if(next.autoStatus==='ready'||next.autoStatus==='manual')_reviewCrop(next);else _editPage(state.pages.indexOf(next));
    return true;
  }
  function _fullCorners(img){const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;return{tl:{x:0,y:0},tr:{x:w,y:0},br:{x:w,y:h},bl:{x:0,y:h}};}
  function _saveCurrent(){
    const p=state.pages[state.editingIndex];if(!p)return;
    p.filter=state.currentFilter;p.adjustments={...state.adjustments};
  }
  function _editPage(index){
    if(busy||!state.pages[index])return;
    _saveCurrent();state.editingIndex=index;
    const page=state.pages[index];state.currentFilter=page.filter;state.adjustments={...page.adjustments};state._currentCropped=page.croppedImg;
    $('scanSourceName').textContent=`Page ${index+1}`;
    cropEditor.img=page.sourceImg;cropEditor.rotation=0;cropEditor.pendingTransform=null;cropEditor.corners=copy(page.cropCorners);cropEditor.legacyCorners=copy(page.previousCorners||page.cropCorners);cropEditor.detectionNeedsReview=page.needsCropReview;
    zoom=1;showScreen('filter');_syncControls();_renderPages();_paintPageNow(page);const rendering=_reprocess();_updateAutoStatus();return rendering;
  }
  function _syncControls(){
    for(const key of ['brightness','contrast','sharpness','saturation']){$('sl_'+key).value=state.adjustments[key]||0;$('sv_'+key).textContent=state.adjustments[key]||0;}
    $('applyToAll').checked=state.applyToAll;
    _buildFilters();
    $('scanFooterInfo').textContent=state.pages.length?`${state.editingIndex+1} / ${state.pages.length}`:'';
  }
  function _buildFilters(){
    const grid=$('filterStrip');
    if($('scanHandwritingNote'))$('scanHandwritingNote').hidden=state.currentFilter!=='handwriting';
    if(grid.children.length===8){
      for(const b of grid.children){b.classList.toggle('active',b.dataset.filter===state.currentFilter);b.setAttribute('aria-pressed',String(b.dataset.filter===state.currentFilter));}
      for(const b of $('scanExtraFilters').children)b.setAttribute('aria-pressed',String(b.dataset.filter===state.currentFilter));
      return;
    }
    grid.replaceChildren();
    for(const id of ['original','enhance','magicpro','lighten','noshadow','bw','eco','handwriting']){
      const label=id==='handwriting'?'Remove Handwriting':id==='magicpro'?'Smart Clean':FILTERS.find(f=>f.id===id).name;
      const b=document.createElement('button');b.type='button';b.className='filter-card'+(id===state.currentFilter?' active':'');b.dataset.filter=id;b.setAttribute('aria-pressed',String(id===state.currentFilter));
      const icon=document.createElement('span');icon.className='scan-filter-icon';icon.setAttribute('aria-hidden','true');icon.innerHTML=filterIcons[id];
      const text=document.createElement('span');text.className='fc-label';text.textContent=label;b.append(icon,text);
      if(id==='handwriting'){b.title='Blank page with clean, straight ruling: for notebook, register and graph pages';b.setAttribute('aria-describedby','scanHandwritingNote');}
      // A swipe across the filter row (phones) or a drag must not pick a filter.
      let sx=0,sy=0,moved=false;
      b.addEventListener('pointerdown',e=>{sx=e.clientX;sy=e.clientY;moved=false;});
      b.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-sx,e.clientY-sy)>8)moved=true;});
      b.onclick=e=>{if(moved){moved=false;e.preventDefault();return;}_selectFilter(id);b.blur();};
      grid.append(b);
    }
    $('scanExtraFilters').replaceChildren();
    for(const id of ['bwsoft','grayscale','invert']){const b=document.createElement('button');b.dataset.filter=id;b.textContent=FILTERS.find(f=>f.id===id).name;b.setAttribute('aria-pressed',String(id===state.currentFilter));b.onclick=()=>_selectFilter(id);$('scanExtraFilters').append(b);}
  }
  function _selectFilter(id){
    if(busy)return;if(state.screen==='crop'){toast('Apply or cancel your crop first.','warning');return;}
    state.currentFilter=id;_applySettings();_buildFilters();_reprocess();
  }
  function _applySettings(){
    _saveCurrent();if(state.applyToAll)for(const p of state.pages){p.filter=state.currentFilter;p.adjustments={...state.adjustments};}
    _renderPages();
  }
  async function _renderFiltered(image,filter,adjustments,isCurrent=()=>true){
    if(window.ScanRenderer)return ScanRenderer.render(image,filter,adjustments,isCurrent);
    if(!isCurrent())return null;const c=document.createElement('canvas');c.width=image.naturalWidth||image.width;c.height=image.naturalHeight||image.height;c.getContext('2d').drawImage(image,0,0);applyFilterToContext(c.getContext('2d'),c.width,c.height,filter,adjustments);return c;
  }
  async function _reprocess(){
    const img=state._currentCropped;if(!img)return;
    const rev=++previewRevision,current=()=>rev===previewRevision&&state._currentCropped===img;
    $('previewCanvas').setAttribute('aria-busy','true');
    const page=state.pages[state.editingIndex];
    const findingEdges=page&&(page.autoStatus==='pending'||page.autoStatus==='processing');
    const detecting=!!(findingEdges&&review.has(page)&&isPhone());$('screen-filter').classList.toggle('is-detecting',detecting);$('scanEditor').classList.toggle('is-detecting',detecting);
    if(detecting){_paintImmediate(page.sourceImg);$('scanEditorTitle').textContent='Crop';$('scanPreviewStatus').textContent='AI is finding the page edges…';$('previewCanvas').setAttribute('aria-busy','false');return;}
    $('scanPreviewStatus').textContent=findingEdges?'Updating filter · finding document edges…':'Processing preview…';
    try{const rendered=window.ScanRenderer?await ScanRenderer.preview(img,state.currentFilter,{...state.adjustments},current):await _renderFiltered(img,state.currentFilter,{...state.adjustments},current);if(!rendered||!current())return;
      const target=$('previewCanvas'),scale=Math.min(1800/rendered.width,1800/rendered.height,1);target.width=Math.max(1,Math.round(rendered.width*scale));target.height=Math.max(1,Math.round(rendered.height*scale));target.getContext('2d').drawImage(rendered,0,0,target.width,target.height);_applyZoom();
      const active=state.pages[state.editingIndex];
      if(active&&active.croppedImg===img){_cacheThumbnail(active,rendered,_thumbnailKey(active));_renderPages();}
      $('scanPreviewStatus').textContent=active&&(active.autoStatus==='pending'||active.autoStatus==='processing')?'Finding document edges…':'';
      // Remove Handwriting only treats ruled pages; say so instead of quietly
      // showing an ordinary clean scan.
      if(state.currentFilter==='handwriting'&&(rendered.filterInfo==='none'||rendered.filterInfo==='table')){
        const note=rendered.filterInfo==='table'?'Printed form or table: nothing was removed, so no printed words are lost. Remove Handwriting works on notebook and graph pages.':'No ruled lines found, so nothing was removed. Remove Handwriting works on notebook and graph pages. If this is one, crop it to the page edges.';
        $('scanPreviewStatus').textContent=note;
        if(active&&!active.hwNoticeShown){active.hwNoticeShown=true;toast(note,'info',7000);}
      }
      $('previewCanvas').setAttribute('aria-busy','false');shownPage=active;
      _prefetchNeighbours(rev);_filterThumbs(active);
    }catch(error){if(current()){$('scanPreviewStatus').textContent='Preview failed. Please try another filter.';$('previewCanvas').setAttribute('aria-busy','false');}console.error(error);}
  }
  /* Phone filter strip: each filter as a small picture of this page. */
  let thumbsTask=null;
  function _filterThumbs(page){
    if(!isPhone()||!page||!window.ScanRenderer||thumbsTask)return;
    const src=page.croppedImg;
    const show=()=>{const t=page._ft;if(!t||t.source!==page.croppedImg)return;for(const card of $('filterStrip').children){const url=t.urls[card.dataset.filter];if(!url)continue;const icon=card.querySelector('.scan-filter-icon');let im=icon.querySelector('img.fc-thumb');if(!im){im=document.createElement('img');im.className='fc-thumb';im.alt='';icon.append(im);}if(im.src!==url)im.src=url;}};
    if(page._ft?.source===src){show();if(Object.keys(page._ft.urls).length>=$('filterStrip').children.length)return;}
    else page._ft={source:src,urls:{}};
    const w=src.naturalWidth||src.width,h=src.naturalHeight||src.height,s=Math.min(160/w,200/h,1),small=document.createElement('canvas');
    small.width=Math.max(1,Math.round(w*s));small.height=Math.max(1,Math.round(h*s));small.getContext('2d').drawImage(src,0,0,small.width,small.height);
    thumbsTask=(async()=>{
      for(const card of [...$('filterStrip').children]){
        const id=card.dataset.filter;if(page._ft.urls[id])continue;
        if(page.croppedImg!==src||state.pages[state.editingIndex]!==page||state.screen!=='filter')break;
        await new Promise(r=>setTimeout(r,30));
        try{const c=await ScanRenderer.render(small,id,{});if(c&&page._ft.source===src){page._ft.urls[id]=c.toDataURL('image/jpeg',.82);show();}}catch(e){break;}
      }
    })().finally(()=>{thumbsTask=null;});
  }
  function _paintImmediate(image,sizeFrom=image){
    const target=$('previewCanvas'),w=sizeFrom.naturalWidth||sizeFrom.width,h=sizeFrom.naturalHeight||sizeFrom.height,s=Math.min(1400/w,1400/h,1);
    target.width=Math.max(1,Math.round(w*s));target.height=Math.max(1,Math.round(h*s));const x=target.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(image,0,0,target.width,target.height);_applyZoom();
  }
  /* What the page looks like right now, before its filter has run again:
     the treated preview if one is kept, else its treated thumbnail; never the
     untreated photo flashing in for a moment. Same page re-opened (its crop
     just finished): keep showing what is there until the new render is ready. */
  let shownPage=null;
  function _paintPageNow(page){
    const img=page.croppedImg,hit=window.ScanRenderer?.peek?.(img,state.currentFilter,state.adjustments),a=state.adjustments||{};
    const untreated=state.currentFilter==='original'&&!a.brightness&&!a.contrast&&!a.sharpness&&!a.saturation;
    if(hit)_paintImmediate(hit,img);
    else if(untreated)_paintImmediate(img);
    else if(shownPage!==page){const t=page._thumbnail;if(t&&t.source===img&&t.key===_thumbnailKey(page))_paintImmediate(t.canvas,img);else _paintImmediate(img);}
    shownPage=page;
  }
  /* While the user looks at a page, treat the nearby pages (three each way)
     in the background so a wheel notch or swipe lands on a finished page. */
  function _prefetchNeighbours(rev){
    if(!window.ScanRenderer?.peek)return;const i=state.editingIndex;
    for(const d of [1,-1,2,-2,3,-3]){const j=i+d,p=state.pages[j];if(!p?.croppedImg||p.autoStatus==='pending'||p.autoStatus==='processing')continue;
      const f=p.filter||state.currentFilter,a={...(p.adjustments||{})};if(ScanRenderer.peek(p.croppedImg,f,a))continue;
      ScanRenderer.preview(p.croppedImg,f,a,()=>rev===previewRevision).catch(()=>{});}
  }
  function _thumbnailKey(page){const a=page.adjustments||{};return JSON.stringify([!!window.cvReady,page.filter,a.brightness||0,a.contrast||0,a.sharpness||0,a.saturation||0]);}
  function _smallThumbnail(image){
    const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height,s=Math.min(96/w,100/h,1),c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));c.getContext('2d').drawImage(image,0,0,c.width,c.height);return c;
  }
  function _cacheThumbnail(page,image,key){page._thumbnail={source:page.croppedImg,key,canvas:_smallThumbnail(image)};}
  function _baseThumbnail(page){
    if(page._baseThumbnail?.source!==page.croppedImg)page._baseThumbnail={source:page.croppedImg,canvas:_smallThumbnail(page.croppedImg)};
    return page._baseThumbnail.canvas;
  }
  function _thumbnailCurrent(job){return state.pages.includes(job.page)&&job.page.croppedImg===job.image&&_thumbnailKey(job.page)===job.key;}
  function _queueThumbnails(){
    if(thumbnailTask)return;
    thumbnailTask=(async()=>{
      while(thumbnailJobs.size){
        await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
        const [id,job]=thumbnailJobs.entries().next().value;thumbnailJobs.delete(id);
        if(!_thumbnailCurrent(job))continue;
        if(job.page._thumbnail?.source===job.image&&job.page._thumbnail.key===job.key)continue;
        try{
          const small=_baseThumbnail(job.page);
          const canvas=window.ScanRenderer?await ScanRenderer.render(small,job.filter,job.adjustments,()=>_thumbnailCurrent(job)):small;
          if(!window.ScanRenderer)applyFilterToContext(canvas.getContext('2d'),canvas.width,canvas.height,job.filter,job.adjustments);
          if(!canvas)continue;
          if(!_thumbnailCurrent(job))continue;
          job.page._thumbnail={source:job.image,key:job.key,canvas};
          _renderPages();
        }catch(error){console.warn('Thumbnail treatment unavailable:',error);}
      }
    })().finally(()=>{thumbnailTask=null;if(thumbnailJobs.size)_queueThumbnails();});
  }
  function _pageCropLabel(page){
    if(page.autoStatus==='pending'||page.autoStatus==='processing')return 'Finding edges';
    if(page.needsCropReview)return 'Check crop';
    const full=_fullCorners(page.sourceImg),q=page.cropCorners;
    return q&&['tl','tr','br','bl'].some(k=>Math.hypot(q[k].x-full[k].x,q[k].y-full[k].y)>3)?'Cropped':'Full image';
  }
  function _renderPages(){
    if(pageDragging)return;
    const list=$('scanPageList'),existing=new Map([...list.children].map(item=>[item.dataset.id,item])),ids=new Set(state.pages.map(p=>String(p.id)));
    state.pages.forEach((p,index)=>{
      let item=existing.get(String(p.id)),b=item?.querySelector('.scan-page');
      if(!item){
        // Each rail entry = page button + its own remove button (never nested).
        item=document.createElement('div');item.className='scan-page-item';item.dataset.id=p.id;
        b=document.createElement('button');b.type='button';b.dataset.id=p.id;
        const wrap=document.createElement('span');wrap.className='scan-page-picture';wrap.append(document.createElement('canvas'));
        const num=document.createElement('span');num.className='scan-page-number';
        const meta=document.createElement('span');meta.className='scan-page-meta';b.append(wrap,num,meta);
        b.onclick=()=>{if(state.screen==='crop'){toast('Apply or cancel your crop before changing pages.','warning');return;}const at=state.pages.findIndex(page=>String(page.id)===item.dataset.id);if(at>=0)_editPage(at);};
        const remove=document.createElement('button');remove.type='button';remove.className='scan-page-remove';remove.textContent='×';
        remove.onclick=e=>{e.stopPropagation();_removePage(item.dataset.id);};
        item.append(b,remove);
      }
      item.querySelector('.scan-page-remove').setAttribute('aria-label',`Remove page ${index+1}`);item.querySelector('.scan-page-remove').title=`Remove page ${index+1}`;
      b.className='scan-page'+(index===state.editingIndex?' active':'');b.setAttribute('aria-label',`Page ${index+1}${p.needsCropReview?', check corners':''}`);b.setAttribute('aria-current',String(index===state.editingIndex));
      b.title=`Page ${index+1}`;
      b.dataset.autoStatus=p.autoStatus||'ready';
      const key=_thumbnailKey(p),cached=p._thumbnail?.source===p.croppedImg&&p._thumbnail.key===key;
      // Keep batch-wide filter changes independent of hundreds of full photos.
      // The existing small preview stays visible while its new treatment queues.
      const neutral=p.filter==='original'&&!Object.values(p.adjustments||{}).some(Boolean);
      const thumb=cached?p._thumbnail.canvas:neutral?_baseThumbnail(p):p._thumbnail?.source===p.croppedImg?p._thumbnail.canvas:_baseThumbnail(p);
      if(b._scanImage!==thumb){const c=b.querySelector('canvas'),small=_smallThumbnail(thumb);c.width=small.width;c.height=small.height;c.getContext('2d').drawImage(small,0,0);b._scanImage=thumb;}
      if(!cached&&p.autoStatus!=='pending'&&p.autoStatus!=='processing'){thumbnailJobs.set(p.id,{page:p,image:p.croppedImg,key,filter:p.filter,adjustments:{...p.adjustments}});_queueThumbnails();}
      b.querySelector('.scan-page-picture').setAttribute('aria-busy',String(!cached&&p.autoStatus!=='pending'&&p.autoStatus!=='processing'));
      b.querySelector('.scan-page-number').textContent=index+1;
      b.querySelector('.scan-page-meta').textContent=`${FILTERS.find(f=>f.id===p.filter)?.name||p.filter} · ${_pageCropLabel(p)}`;
      const warning=b.querySelector('.scan-page-warning');
      if(p.needsCropReview&&!warning){const mark=document.createElement('span');mark.className='scan-page-warning';mark.textContent='!';mark.title='Check suggested corners';b.append(mark);}else if(!p.needsCropReview&&warning)warning.remove();
      if(list.children[index]!==item)list.insertBefore(item,list.children[index]||null);
    });
    for(const [id,b] of existing)if(!ids.has(id))b.remove();
    if(typeof Sortable!=='undefined'&&!sortable)sortable=Sortable.create(list,{animation:120,ghostClass:'sortable-ghost',filter:'.scan-page-remove',preventOnFilter:false,delayOnTouchOnly:true,delay:150,onStart:()=>{pageDragging=true;},onMove:()=>!busy&&state.screen!=='crop',onEnd:e=>{
      pageDragging=false;_saveCurrent();const selected=state.pages[state.editingIndex]?.id;const [p]=state.pages.splice(e.oldIndex,1);state.pages.splice(e.newIndex,0,p);state.editingIndex=state.pages.findIndex(p=>p.id===selected);_renderPages();_syncControls();
    }});
    $('scanFooterInfo').textContent=state.pages.length?`${Math.max(0,state.editingIndex)+1} / ${state.pages.length}`:'';
  }
  // Remove one page from anywhere in the rail. Running auto-crop/thumbnail
  // jobs own their page object, so they simply drop the removed page.
  function _removePage(id){
    if(busy||importing){toast('Please wait for the current images to finish.','warning');return;}
    if(state.screen==='crop'){toast('Apply or cancel your crop before removing pages.','warning');return;}
    const at=state.pages.findIndex(p=>String(p.id)===String(id));if(at<0)return;
    _saveCurrent();
    const selectedId=state.pages[state.editingIndex]?.id;
    const [removed]=state.pages.splice(at,1);thumbnailJobs.delete(removed.id);
    _finalizeRemoval();lastRemoved={items:[{page:removed,at}],timer:setTimeout(_finalizeRemoval,7000)};
    if(!state.pages.length){state.editingIndex=-1;state._currentCropped=null;_renderPages();_updateAutoStatus();_closeEditor();showScreen('upload');}
    else if(removed.id===selectedId){state.editingIndex=-1;_editPage(Math.min(at,state.pages.length-1));}
    else{state.editingIndex=state.pages.findIndex(p=>p.id===selectedId);_renderPages();_syncControls();if(state.screen==='export')_renderExportPreview();}
    _updateAutoStatus();
    _undoToast(state.pages.length?`Page ${at+1} removed.`:'All pages removed.');
  }
  // A removed page can be restored for a few seconds (a mis-tap on a phone
  // should never cost a scan). PDF sources are released only after that.
  let lastRemoved=null;
  function _finalizeRemoval(){if(!lastRemoved)return;clearTimeout(lastRemoved.timer);for(const {page} of lastRemoved.items)if(page.pdfSource)ScanPdf.release(page);lastRemoved=null;}
  function _undoRemove(){
    if(!lastRemoved||busy||importing||state.screen==='crop')return;
    clearTimeout(lastRemoved.timer);const items=lastRemoved.items.slice().sort((a,b)=>a.at-b.at);lastRemoved=null;
    for(const {page,at} of items){
      // A crop job that was running when the page left must run again.
      if(page.autoStatus==='processing')page.autoStatus='pending';
      state.pages.splice(Math.min(at,state.pages.length),0,page);
    }
    state.editingIndex=-1;_editPage(state.pages.indexOf(items[0].page));_queueAutoCrops();_updateAutoStatus();
    if(state.screen==='export')_renderExportPreview();
    toast(items.length>1?`${items.length} pages restored ✓`:'Page restored ✓','success');
  }
  // The editor's × closes the scan and discards every imported page, so the
  // next upload always starts clean. Undo is offered for a few seconds.
  function _discardAll(){
    if(busy){toast('Please wait for the current step to finish.','warning');return;}
    if(importing){toast('Please let these images finish loading first.','warning');return;}
    const count=state.pages.length;
    if(count){
      _saveCurrent();_finalizeRemoval();
      lastRemoved={items:state.pages.map((page,at)=>({page,at})),timer:setTimeout(_finalizeRemoval,7000)};
      state.pages=[];thumbnailJobs.clear();
    }
    state.editingIndex=-1;state._currentCropped=null;previewRevision++;
    _renderPages();_updateAutoStatus();
    $('scanEditor').hidden=true;$('scanBackdrop').hidden=true;_lockPage(false);$('resumeEditor').hidden=true;
    showScreen('upload');focusBeforeEditor?.focus();
    if(count)_undoToast(count>1?`Scan closed. ${count} pages discarded.`:'Scan closed. Page discarded.');
  }
  function _undoToast(message){
    if(typeof toast!=='function')return;toast(message,'info',6500);
    const el=$('toast');if(!el)return;const undo=document.createElement('button');undo.type='button';undo.className='toast-undo';undo.textContent='Undo';
    undo.onclick=()=>{el.classList.remove('show');_undoRemove();};el.append(' ',undo);
  }
  function _fitCrop(){
    if(state.screen!=='crop')return;const viewport=$('screen-crop');cropEditor._maxW=Math.max(80,viewport.clientWidth-8);cropEditor._maxH=Math.max(80,viewport.clientHeight-8);cropEditor.draw();
  }
  /* Freeze the page behind the editor. overflow:hidden alone does not stop
     phones from scrolling the page when a swipe reaches the end of the editor,
     so the body is pinned in place and the scroll position restored on close. */
  let _lockY=0;
  function _lockPage(on){const b=document.body,h=document.documentElement;
    if(on){if(b.classList.contains('scan-editor-open'))return;_lockY=window.scrollY||0;h.classList.add('scan-editor-open');b.classList.add('scan-editor-open');b.style.top=(-_lockY)+'px';}
    else{if(!b.classList.contains('scan-editor-open'))return;h.classList.remove('scan-editor-open');b.classList.remove('scan-editor-open');b.style.top='';window.scrollTo(0,_lockY);}}
  function _applyZoom(){
    const canvas=$('previewCanvas'),stage=$('scanWorkstage');$('scanZoomValue').textContent=Math.round(zoom*100)+'%';stage.dataset.zoomed=String(zoom>1);
    if(zoom===1){canvas.style.width='';canvas.style.height='';canvas.style.maxWidth='100%';canvas.style.maxHeight='100%';return;}
    const fit=Math.min((stage.clientWidth-32)/canvas.width,(stage.clientHeight-32)/canvas.height,1);canvas.style.width=Math.round(canvas.width*fit*zoom)+'px';canvas.style.height=Math.round(canvas.height*fit*zoom)+'px';canvas.style.maxWidth='none';canvas.style.maxHeight='none';
  }
  function _enterCrop(){if(busy||!state.pages.length)return;_saveCurrent();showScreen('crop');{const b=$('scanMobileBar')?.querySelector('[data-for=crop] [data-act=all] span');if(b)b.textContent='All';}_showDetectionBadge(cropEditor.detectionNeedsReview?.25:.8);}
  function _cancelCrop(){const p=state.pages[state.editingIndex];if(!p)return;cropEditor.img=p.sourceImg;cropEditor.rotation=0;cropEditor.corners=copy(p.cropCorners);cropEditor.legacyCorners=copy(p.previousCorners||p.cropCorners);state._currentCropped=p.croppedImg;showScreen('filter');_paintImmediate(p.croppedImg);_reprocess();_updateAutoStatus();_queueAutoCrops();}
  async function _commitCrop(){
    if(busy)return;showProcessing('Applying crop…');
    _invalidateAuto(state.pages[state.editingIndex]);let chain=false;
    try{
      let result,image;
      if(window.ScanProcessor?.available){result=await ScanProcessor.warp(cropEditor._getRotatedImg(),copy(cropEditor.corners),{preview:true});image=await _imageFromBlob(result.blob);}
      else image=window.cvReady?await cropEditor.applyCrop():await cropEditor.perspectiveCrop();
      const p=state.pages[state.editingIndex];p.previewOnly=!!result?.previewOnly;p.dewarped=!!result?.dewarped;
      p.sourceImg=cropEditor._getRotatedImg();p.cropCorners=copy(cropEditor.corners);p.previousCorners=copy(cropEditor.legacyCorners||cropEditor.corners);p.croppedImg=image;p.needsCropReview=false;p.autoProfile=false;
      if(cropEditor.pendingTransform){(p.sourceOperations||=[]).push(cropEditor.pendingTransform);cropEditor.pendingTransform=null;}
      cropEditor.img=p.sourceImg;cropEditor.rotation=0;state._currentCropped=image;zoom=1;review.delete(p);showScreen('filter');_renderPages();
      chain=isPhone()&&state.pages.some(q=>review.has(q));
      // all new photos cropped: show the document from its first new page
      if(!chain&&isPhone()&&batchFirst&&batchFirst!==p&&state.pages.includes(batchFirst)){const first=state.pages.indexOf(batchFirst);batchFirst=null;setTimeout(()=>_editPage(first),0);}
      else{if(!chain)batchFirst=null;if(!chain)_reprocess();}
    }catch(error){console.error(error);if(cropEditor.pendingTransform){cropEditor.pendingTransform=null;const p=state.pages[state.editingIndex];cropEditor.img=p.sourceImg;cropEditor.rotation=0;cropEditor.corners=copy(p.cropCorners);cropEditor.legacyCorners=copy(p.previousCorners||p.cropCorners);}toast('Could not apply crop. Adjust the corners and try again.','error');}
    finally{hideProcessing();if(chain&&!_nextReview())_reprocess();_queueAutoCrops();}
  }
  async function _transform(kind){
    if(busy||!state.pages.length)return;
    cropEditor.pendingTransform=kind;
    if(kind==='left'||kind==='right'){cropEditor.rotate(kind==='left'?-90:90);}
    else{
      const img=cropEditor._getRotatedImg(),w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.translate(kind==='horizontal'?w:0,kind==='vertical'?h:0);ctx.scale(kind==='horizontal'?-1:1,kind==='vertical'?-1:1);ctx.drawImage(img,0,0);
      const flip=q=>{const points=['tl','tr','br','bl'].map(k=>({x:kind==='horizontal'?w-q[k].x:q[k].x,y:kind==='vertical'?h-q[k].y:q[k].y}));return _sortCorners(points);};
      cropEditor.corners=flip(cropEditor.corners);cropEditor.legacyCorners=flip(cropEditor.legacyCorners||cropEditor.corners);cropEditor.img=c;cropEditor.rotation=0;cropEditor.draw();
    }
    if(state.screen==='crop')_fitCrop();else await _commitCrop();
  }
  function _bindWorkspace(){
    $('scanWorkstage').append($('scanCropOptions'));
    $('scanClose').onclick=_discardAll;$('scanAddImages').onclick=()=>{if(!busy&&state.screen!=='crop')$('fileInputScanner').click();};
    $('scanCropToggle').onclick=()=>state.screen==='crop'?_cancelCrop():_enterCrop();$('scanCancelCrop').onclick=_cancelCrop;
    $('scanConfirm').onclick=()=>{if(busy)return;if(state.screen==='crop')_commitCrop();else if(state.screen==='export')_editPage(state.editingIndex);else{_saveCurrent();_openDownloadDialog();}};
    $('scanOriginalImages').onclick=()=>{if(busy)return;for(const p of state.applyToAll?state.pages:[state.pages[state.editingIndex]]){_invalidateAuto(p);p.croppedImg=p.sourceImg;p.cropCorners=_fullCorners(p.sourceImg);p.filter='original';p.adjustments={brightness:0,contrast:0,sharpness:0,saturation:0};p.needsCropReview=false;}state.currentFilter='original';state.adjustments={brightness:0,contrast:0,sharpness:0,saturation:0};_editPage(state.editingIndex);};
    $('btnResetCrop').onclick=async()=>{if(busy)return;_invalidateAuto(state.pages[state.editingIndex]);showProcessing('AI is finding the page edges…');try{if(window.ScanProcessor?.available){const source=cropEditor._getRotatedImg(),result=await ScanProcessor.detect(source,{crop:false});cropEditor.img=source;cropEditor.rotation=0;cropEditor.corners=copy(result.corners);cropEditor.legacyCorners=copy(result.previousCorners||result.corners);cropEditor.detectionNeedsReview=result.needsReview;}else await cropEditor.resetCorners();_fitCrop();}catch(error){toast('Detection failed. Please adjust corners manually.','error');}finally{hideProcessing();}};
    $('btnFitCrop').onclick=()=>{cropEditor.fitFull();_fitCrop();};$('btnPreviousDetection').onclick=()=>{cropEditor.useOriginalDetection();_fitCrop();};
    for(const kind of ['left','right','horizontal','vertical'])$('scanTransform-'+kind).onclick=()=>_transform(kind);
    // phone step bar (crop: Left Right All Next; filters: Left Crop Add More Done)
    const isFull=q=>{const img=cropEditor._getRotatedImg(),w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,f={tl:[0,0],tr:[w,0],br:[w,h],bl:[0,h]};return Object.keys(f).every(k=>Math.hypot(q[k].x-f[k][0],q[k].y-f[k][1])<3);};
    const syncAll=()=>{const b=$('scanMobileBar')?.querySelector('[data-for=crop] [data-act=all] span');if(b&&cropEditor.corners)b.textContent=isFull(cropEditor.corners)?'AI Auto':'All';};
    $('scanMobileBar')?.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(!b||busy)return;const act=b.dataset.act;
      if(act==='left'||act==='right'){_transform(act);return;}
      if(act==='all'){if(isFull(cropEditor.corners)){const p=state.pages[state.editingIndex];cropEditor.corners=copy(p&&!isFull(p.cropCorners)?p.cropCorners:(cropEditor.legacyCorners||cropEditor.corners));}else cropEditor.fitFull();_fitCrop();syncAll();return;}
      if(act==='next'){_commitCrop();return;}
      if(act==='crop'){_enterCrop();syncAll();return;}
      if(act==='add'){$('scanAddImages').click();return;}
      if(act==='more'){$('scanEditor').classList.toggle('show-more');const d=$('scanEditor').querySelector('.scan-filter-more details');if(d)d.open=$('scanEditor').classList.contains('show-more');b.setAttribute('aria-pressed',String($('scanEditor').classList.contains('show-more')));return;}
      if(act==='done'){$('scanConfirm').click();}});
    $('scanOriginalProxy')?.addEventListener('click',()=>$('scanOriginalImages').click());
    $('cropCanvas').addEventListener('pointerup',()=>setTimeout(syncAll,0));
    $('scanDeletePage').onclick=()=>{const p=state.pages[state.editingIndex];if(p)_removePage(p.id);};
    $('applyToAll').onchange=e=>{state.applyToAll=e.target.checked;if(state.applyToAll)_applySettings();};
    for(const key of ['brightness','contrast','sharpness','saturation'])$('sl_'+key).oninput=e=>{if(busy)return;state.adjustments[key]=Number(e.target.value);$('sv_'+key).textContent=e.target.value;_applySettings();_reprocess();};
    $('scanZoomIn').onclick=()=>{zoom=Math.min(3,zoom+.25);_applyZoom();};$('scanZoomOut').onclick=()=>{zoom=Math.max(1,zoom-.25);_applyZoom();};
    /* Mouse wheel / trackpad over the page moves through the pages (one page
       per notch), and the page list follows. When the page is zoomed in the
       wheel scrolls the zoomed page as usual. PageUp/PageDown and the arrow
       keys do the same from the keyboard. */
    let wheelAcc=0,wheelAt=0,wheelSeen=0;
    const stepPage=dir=>{if(busy||state.screen!=='filter')return false;const next=state.editingIndex+dir;if(next<0||next>=state.pages.length)return false;_editPage(next);
      requestAnimationFrame(()=>$('scanPageList').querySelector('[aria-current="true"],.active')?.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'}));return true;};
    $('scanWorkstage').addEventListener('wheel',e=>{
      if(state.screen!=='filter'||e.ctrlKey||zoom>1||state.pages.length<2)return;
      e.preventDefault();const now=performance.now();if(now-wheelSeen>300)wheelAcc=0;wheelSeen=now;
      if(now-wheelAt<320){wheelAcc=0;return;}            // one page per notch / per swipe burst
      wheelAcc+=e.deltaMode===1?e.deltaY*40:e.deltaY;
      if(Math.abs(wheelAcc)<60)return;
      const dir=wheelAcc>0?1:-1;wheelAcc=0;wheelAt=now;stepPage(dir);
    },{passive:false});
    /* Phones: swipe the photo left/right to move between pages. */
    let tx=0,ty=0,tt=0,multi=false;
    $('scanWorkstage').addEventListener('touchstart',e=>{multi=e.touches.length>1;const t=e.touches[0];tx=t.clientX;ty=t.clientY;tt=performance.now();},{passive:true});
    $('scanWorkstage').addEventListener('touchmove',e=>{if(!multi&&state.screen==='filter'&&zoom<=1&&e.cancelable)e.preventDefault();},{passive:false});
    $('scanWorkstage').addEventListener('touchend',e=>{
      if(multi||state.screen!=='filter'||zoom>1||state.pages.length<2)return;const t=e.changedTouches[0],dx=t.clientX-tx,dy=t.clientY-ty;
      if(performance.now()-tt>900)return;
      if(Math.abs(dx)>45&&Math.abs(dx)>1.3*Math.abs(dy))stepPage(dx<0?1:-1);       // swipe left/right
      else if(Math.abs(dy)>45&&Math.abs(dy)>1.3*Math.abs(dx))stepPage(dy<0?1:-1);  // swipe up/down, like scrolling a stack
    },{passive:true});
    $('scanEditor').addEventListener('keydown',e=>{
      if(state.screen!=='filter'||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))return;
      if(e.key==='PageDown'||e.key==='ArrowDown'){if(stepPage(1))e.preventDefault();}
      else if(e.key==='PageUp'||e.key==='ArrowUp'){if(stepPage(-1))e.preventDefault();}
    });
    $('scanEditor').addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();if(state.screen==='crop')_cancelCrop();else _discardAll();}
      if(e.key==='Tab'){const elements=[...$('scanEditor').querySelectorAll('button:not(:disabled),input,select,summary,[tabindex="0"]')].filter(el=>el.getClientRects().length);const first=elements[0],last=elements.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
    });
    _buildFilters();
  }

  /* ── DOWNLOAD DIALOG ─────────────────────────────────────────
     After the filter step a small window in the middle of the screen asks
     for the format (PDF or Image), like phone scanner apps. The PDF options
     are the same controls the export screen used, moved into the window. */
  let _dlFormat='pdf';
  function _openDownloadDialog(){
    if(!state.pages.length){toast('No pages to export','error');return;}
    let m=document.getElementById('scanDlDialog');
    if(!m){
      m=document.createElement('div');m.id='scanDlDialog';m.className='sdl-backdrop';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-labelledby','sdlTitle');
      m.innerHTML='<div class="sdl-panel">'+
        '<div class="sdl-head"><h2 id="sdlTitle">Select Download Format</h2><button type="button" class="sdl-x" aria-label="Close" data-sdl="close">&#10005;</button></div>'+
        '<div class="sdl-formats" role="radiogroup" aria-label="Format">'+
          '<button type="button" class="sdl-fmt" role="radio" data-fmt="pdf"><svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><path d="M10 4h20l10 10v30H10z" fill="#ef4423"/><path d="M30 4v10h10z" fill="#ffb4a3"/><text x="25" y="35" text-anchor="middle" font-size="11" font-weight="800" fill="#fff" font-family="Arial,sans-serif">PDF</text></svg><span>PDF</span></button>'+
          '<button type="button" class="sdl-fmt" role="radio" data-fmt="image"><svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><rect x="5" y="9" width="38" height="30" rx="4" fill="#2f8cff"/><circle cx="16" cy="19" r="4" fill="#fff"/><path d="M5 35l12-12 9 9 6-6 11 11v2a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="#7cc0ff"/></svg><span>Image</span></button>'+
        '</div>'+
        '<div class="sdl-opts" id="sdlPdfOpts"></div>'+
        '<p class="sdl-note" id="sdlImgNote"></p>'+
        '<p class="sdl-note sdl-idnote" id="sdlIdNote" hidden></p>'+
        '<div class="sdl-foot"><span class="sdl-count" id="sdlCount"></span><div class="sdl-acts"><button type="button" class="sdl-share" data-sdl="share" title="Send to WhatsApp, Gmail and other apps"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg><span>Share</span></button><button type="button" class="sdl-dl" data-sdl="go">Download</button></div></div>'+
      '</div>';
      const st=document.createElement('style');st.textContent=
        '.sdl-backdrop{position:fixed;inset:0;z-index:10100;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;padding:16px}'+
        '.sdl-backdrop.show{display:flex}'+
        '.sdl-panel{--card:#1b1b1e;--card-2:#262629;--card-3:#2b2b30;--border:#34343a;--text:#f2f2f4;--text-2:#c3c3ca;--text-3:#9d9da6;background:var(--card);color:var(--text);border:1px solid var(--border);border-radius:16px;width:440px;max-width:100%;max-height:calc(100vh - 32px);overflow:auto;padding:20px 22px;box-shadow:0 18px 50px rgba(0,0,0,.35)}'+
        '.sdl-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.sdl-head h2{font-size:17px;font-weight:800;margin:0;color:var(--text)}'+
        '.sdl-fmt span{color:var(--text)}.sdl-fmt:hover{border-color:var(--primary,#ff6333)}.sdl-opts select{background:var(--card);color:var(--text);border-color:var(--border)}'+
        '.sdl-x{background:none;border:0;color:var(--text-3,#888);font-size:18px;cursor:pointer;padding:4px 8px;border-radius:8px}.sdl-x:hover{background:var(--border,#eee)}'+
        '.sdl-formats{display:flex;gap:12px;margin-bottom:14px}'+
        '.sdl-fmt{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 8px;border:1.5px solid var(--border,#ddd);border-radius:12px;background:transparent;color:inherit;font-weight:700;font-size:14px;cursor:pointer}'+
        '.sdl-fmt[aria-checked="true"]{border-color:var(--primary,#ff6333);background:rgba(255,99,51,.08)}'+
        '.sdl-opts .pdf-options{margin:0}.sdl-opts .po-row{justify-content:space-between}'+
        '.sdl-note{font-size:13px;color:var(--text-3,#777);margin:2px 0 6px}'+
        '.sdl-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px}.sdl-count{font-size:13px;color:var(--text-3,#777)}'+
        '.sdl-dl{background:var(--primary,#ff6333);color:#fff;border:0;border-radius:10px;padding:11px 26px;font-weight:800;font-size:15px;cursor:pointer}.sdl-dl:hover{filter:brightness(1.08)}'+
        '.sdl-acts{display:flex;gap:8px}.sdl-share{display:inline-flex;align-items:center;gap:7px;background:transparent;color:var(--primary,#ff6333);border:1.5px solid var(--primary,#ff6333);border-radius:10px;padding:10px 16px;font-weight:800;font-size:15px;cursor:pointer}.sdl-share:hover{background:rgba(255,99,51,.08)}'+
        '@media(max-width:420px){.sdl-dl{padding:11px 18px}.sdl-share{padding:10px 12px}}'+
        '.sdl-apps{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}.sdl-app{flex:1 1 120px;display:flex;align-items:center;justify-content:center;gap:8px;padding:11px 10px;border:1.5px solid var(--border,#ddd);border-radius:12px;color:inherit;text-decoration:none;font-weight:700;font-size:14px;background:transparent;cursor:pointer}.sdl-app:hover{border-color:var(--primary,#ff6333)}'+
        '.sdl-idnote{background:rgba(255,99,51,.07);border-radius:10px;padding:9px 11px;margin-top:10px;color:var(--text-2,#444)}.sdl-idnote b{color:var(--text,#111)}.sdl-idnote.warn{background:rgba(255,193,7,.14);color:#ffd36b}'+
        '.po-check label{display:flex;align-items:center;gap:8px;font-weight:600;cursor:pointer;flex-wrap:wrap}.po-check input{width:18px;height:18px;accent-color:var(--primary,#ff6333);margin:0}.po-check small{font-weight:400;color:var(--text-3,#777)}'+
        '.sdl-msg{font-size:14px;line-height:1.5;margin:0;color:var(--text-2,#444)}';
      document.head.appendChild(st);document.body.appendChild(m);
      // Reuse the existing PDF option controls (same ids the export code reads).
      const opts=document.querySelector('#screen-export .pdf-options');if(opts)m.querySelector('#sdlPdfOpts').appendChild(opts);
      document.getElementById('pdfLayout')?.addEventListener('change',_syncDl);
      for(const id of ['pdfDuplex','pdfOrientation','pdfPageSize'])document.getElementById(id)?.addEventListener('change',_syncDl);
      m.addEventListener('click',e=>{
        const f=e.target.closest('[data-fmt]');if(f){_dlFormat=f.dataset.fmt;_syncDl();return;}
        const a=e.target.closest('[data-sdl]');
        if(e.target===m||(a&&a.dataset.sdl==='close')){_closeDownloadDialog();return;}
        if(a&&a.dataset.sdl==='go'){_closeDownloadDialog();if(_dlFormat==='pdf')exportAsPDF();else exportAsImages('jpeg');}
        if(a&&a.dataset.sdl==='share'){_closeDownloadDialog();if(_dlFormat==='pdf')exportAsPDF('share');else exportAsImages('jpeg',false,'share');}
      });
      document.addEventListener('keydown',e=>{if(e.key==='Escape'&&m.classList.contains('show'))_closeDownloadDialog();});
    }
    _syncDl();m.classList.add('show');setTimeout(_warmExport,60);setTimeout(()=>m.querySelector('.sdl-dl')?.focus(),30);
  }
  function _syncDl(){
    const m=document.getElementById('scanDlDialog');if(!m)return;const n=state.pages.length;
    m.querySelectorAll('.sdl-fmt').forEach(b=>b.setAttribute('aria-checked',String(b.dataset.fmt===_dlFormat)));
    // Image keeps the Layout/Copies choice (ID card sheets as JPG); page size
    // and orientation only matter there for ID sheets, quality is PDF only.
    const idSel=/^id/.test(document.getElementById('pdfLayout')?.value||''),img=_dlFormat==='image',row=id=>document.getElementById(id)?.closest('.po-row');
    m.querySelector('#sdlPdfOpts').hidden=false;
    [['pdfPageSize',img&&!idSel],['pdfOrientation',img&&!idSel],['pdfQuality',img]].forEach(([id,h])=>{const r=row(id);if(r)r.hidden=h;});
    const isId=/^id/.test(document.getElementById('pdfLayout')?.value||'');
    const cr=document.getElementById('pdfCopiesRow');if(cr)cr.hidden=!isId;
    const dr=document.getElementById('pdfDuplexRow');if(dr)dr.hidden=!isId;
    // ID cards are paired by order: pages 1+2 are card 1, 3+4 card 2, ...
    // Say so plainly, and warn when a card is missing a side, so one
    // person's front is never printed with someone else's back.
    const idn=m.querySelector('#sdlIdNote');
    if(idn){idn.hidden=!isId;
      if(!idn.hidden){const cards=Math.ceil(n/2),list=[];for(let k=0;k<Math.min(cards,4);k++)list.push(`Card ${k+1} = page ${2*k+1}`+(2*k+2<=n?` (front) + page ${2*k+2} (back)`:' (front only)'));
        idn.classList.toggle('warn',n%2===1);
        const land=document.getElementById('pdfOrientation')?.value==='landscape',dup=!!document.getElementById('pdfDuplex')?.checked;
        const hint=`<br><b>Print tip:</b> choose <b>Actual size (100%)</b>, not "Fit", so the card prints at its real size`+(dup?`; turn on <b>both sides</b> and <b>flip on ${land?'short':'long'} edge</b>.`:'.');
        idn.innerHTML=list.join('<br>')+(cards>4?`<br>… ${cards} cards in all`:'')+(n%2===1?`<br><b>Card ${cards} has no back.</b> Add its back photo, or check the order in the page list.`:'<br>Wrong pair? Drag the pages into the right order first.')+(_dlFormat==='pdf'?hint:'');}}
    const note=m.querySelector('#sdlImgNote');note.hidden=_dlFormat!=='image';const sh=_idSheets();note.textContent=sh?(sh.length>1?`ID card sheets → ${sh.length} JPG images (A4 size) in one ZIP file.`:'ID card sheet → one JPG image (A4 size).'):n>1?`${n} pages → ${n} JPG images in one ZIP file.`:'1 page → one JPG image.';
    m.querySelector('#sdlCount').textContent=`${n} page${n!==1?'s':''}`;
  }
  function _closeDownloadDialog(){document.getElementById('scanDlDialog')?.classList.remove('show');}

  /* ── EXPORT SCREEN ────────────────────────────────────────── */
  function _renderExportPreview() {
    const count = document.getElementById('exportPageCount');
    if (count) count.textContent = `${state.pages.length} page${state.pages.length !== 1 ? 's' : ''}`;
  }

  function _bindExportControls() {
    const btnDownloadPDF = document.getElementById('btnDownloadPDF');
    const btnDownloadJPG = document.getElementById('btnDownloadJPG');
    const btnDownloadZIP = document.getElementById('btnDownloadZIP');
    const btnBackPages   = document.getElementById('btnBackToPages');

    if (btnDownloadPDF) btnDownloadPDF.onclick = exportAsPDF;
    if (btnDownloadJPG) btnDownloadJPG.onclick = () => exportAsImages('jpeg');
    if (btnDownloadZIP) btnDownloadZIP.onclick = () => exportAsZIP();
    if (btnBackPages)   btnBackPages.onclick   = () => { showScreen('pages'); _renderPages(); };
  }

  async function exportAsPDF(mode) {
    if (busy) return;
    const share = mode === 'share';
    if (!state.pages.length) { toast('No pages to export', 'error'); return; }
    const base = await (share ? _askShareName : _askFileName)(_defaultBaseName(), 'pdf');
    if (base === null) return;
    showProcessing('Creating PDF…');

    if (!window.jspdf && window.CMVendor) await CMVendor.ensure(['jspdf']);
    if (!window.jspdf) { hideProcessing(); toast('Could not load the PDF engine. Check your connection and try again.', 'error'); return; }
    const { jsPDF } = window.jspdf;
    const pageSize = document.getElementById('pdfPageSize')?.value || 'a4';
    const orientation = document.getElementById('pdfOrientation')?.value || 'portrait';
    const quality = +(document.getElementById('pdfQuality')?.value || 0.98);
    let writer;
    try {
      if(typeof Worker!=='undefined'){
        const worker=new Worker(new URL('js/scan-pdf-worker.js?v=20261116',document.baseURI));let id=0;
        const request=(method,fields={},transfer=[])=>new Promise((resolve,reject)=>{const own=++id,timer=setTimeout(()=>reject(new Error('PDF processing timed out')),120000);worker.onmessage=({data})=>{if(data.id!==own)return;clearTimeout(timer);data.error?reject(new Error(data.error)):resolve(data);};worker.onerror=e=>{clearTimeout(timer);reject(new Error(e.message));};worker.postMessage({id:own,method,...fields},transfer);});
        writer={request,dispose:()=>worker.terminate()};await request('start',{orientation,pageSize});
      }else{
        const doc=new jsPDF({orientation,unit:'mm',format:pageSize});let index=0;
        writer={async request(method,data){if(method==='page'){if(index++)doc.addPage();const W=doc.internal.pageSize.getWidth(),H=doc.internal.pageSize.getHeight(),s=Math.min(W/data.width,H/data.height),w=data.width*s,h=data.height*s;doc.addImage(new Uint8Array(data.bytes),data.format||'JPEG',(W-w)/2,(H-h)/2,w,h);}if(method==='finish')return {bytes:doc.output('arraybuffer')};},dispose(){}};
      }
      const sheets=_idSheets(),idLayout=!!sheets;
      _cardCache.clear();
      const total=idLayout?sheets.length:state.pages.length;
      for (let i = 0; i < total; i++) {
        $('scanBusyText').textContent=`Creating PDF · page ${i+1} / ${total}`;
        let bytes,width,height,format;
        if(idLayout){const c=await _renderIdSheet(sheets[i],pageSize,orientation);const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',quality));if(!blob)throw new Error('Page encoding failed');bytes=await blob.arrayBuffer();width=c.width;height=c.height;format='JPEG';}
        else{
          // Pure black-and-white pages compress far better as PNG than as JPEG (decided in _encodedPage).
          const cur=_encodedPage(state.pages[i],quality);if(i+1<total)_encodedPage(state.pages[i+1],quality); // next page renders while this one is written
          const e=await cur;bytes=await e.blob.arrayBuffer();width=e.width;height=e.height;format=e.format;
        }
        await writer.request('page',{bytes,width,height,format},[bytes]);
      }
      _cardCache.clear();
      const result=await writer.request('finish'),pdf=new Blob([result.bytes],{type:'application/pdf'});
      hideProcessing();
      if(share){_shareFiles([{blob:pdf,name:`${base}.pdf`}],'PDF');return;}
      _downloadBlob(pdf,`${base}.pdf`);
      toast('PDF downloaded! ✓', 'success');
    } catch (e) {
      hideProcessing();
      console.error('PDF export error:', e);
      toast('PDF export failed: ' + e.message, 'error');
    }finally{writer?.dispose();}
  }

  // ID card layout, as a photocopy shop sets a CNIC: front and back side by
  // side at the top of the sheet, at the real ID-1 card size (85.6 x 53.98 mm)
  // so a printout matches the card, 17 mm apart, centred, 9.5 mm from the top.
  // More copies repeat the pair in rows below (10 mm apart, up to 4 per sheet).
  // The ID card sheets for the chosen layout, or null for one scan per page.
  const _ID={CW:85.6,CH:53.98,gap:17,top:9.5,rowGap:10};
  function _pageMM(pageSize,orientation){let [W,H]={a4:[210,297],letter:[215.9,279.4],a3:[297,420]}[pageSize]||[210,297];if(orientation==='landscape')[W,H]=[H,W];return [W,H];}
  function _idRowsFit(pageSize,orientation){const H=_pageMM(pageSize,orientation)[1];return Math.max(1,Math.floor((H-_ID.top-_ID.top+_ID.rowGap)/(_ID.CH+_ID.rowGap)));}
  function _idSheets(){
      const layout=document.getElementById('pdfLayout')?.value||'one';
      if(layout!=='id2'&&layout!=='idduplex')return null;
      const duplex=layout==='idduplex'||!!document.getElementById('pdfDuplex')?.checked;
      // ID cards: each front+back pair is printed "copies" times, 4 rows per sheet.
      // Double-sided: fronts on one page, backs on the next at the mirrored
      // place, so printing both sides (flip on long edge) makes real copies.
      // Rows that really fit the chosen paper (A4 portrait 4, A4 landscape 3,
      // A3 portrait 6), so no copy is silently cut off the bottom.
      const copies=Math.max(1,Math.min(8,+(document.getElementById('pdfCopies')?.value||1))),sheets=[];
      const ID_ROWS=_idRowsFit(document.getElementById('pdfPageSize')?.value||'a4',document.getElementById('pdfOrientation')?.value||'portrait');
      // Several cards share a sheet while there is room: the next card starts
      // on the next free row instead of a new page.
      if(!duplex){let cur=null;for(let k=0;k<state.pages.length;k+=2)for(let c=0;c<copies;c++){if(!cur||cur.rows.length>=ID_ROWS){cur={rows:[]};sheets.push(cur);}cur.rows.push(state.pages.slice(k,k+2));}}
      if(duplex){const SLOTS=2*ID_ROWS,packs=[];let cur=null;
        for(let k=0;k<state.pages.length;k+=2){const pair=state.pages.slice(k,k+2);
          if(cur&&cur.slots.length%2)cur.slots.push(null);            // a new card starts on a new row
          for(let c=0;c<copies;c++){if(!cur||cur.slots.length>=SLOTS){cur={slots:[]};packs.push(cur);}cur.slots.push(pair);}}
        for(const pk of packs){sheets.push({slots:pk.slots.map(p=>p&&p[0]),duplex:1});if(pk.slots.some(p=>p&&p[1]))sheets.push({slots:pk.slots.map(p=>p&&p[1]),duplex:2});}}
      return sheets;
  }
  // Image export: one image per scan, or one JPG per ID card sheet.
  function _imageUnits(format){
    const sheets=_idSheets();
    if(!sheets)return state.pages.map(pg=>()=>_pageToBlob(pg,format));
    _cardCache.clear();
    const pageSize=document.getElementById('pdfPageSize')?.value||'a4',orientation=document.getElementById('pdfOrientation')?.value||'portrait';
    return sheets.map(sh=>async()=>{const c=await _renderIdSheet(sh,pageSize,orientation);const b=await new Promise(r=>c.toBlob(r,'image/jpeg',0.95));if(!b)throw new Error('Page encoding failed');return b;});
  }
  const _cardCache=new Map();
  async function _idCard(pg,CW,CH){
    let c=await _renderExportPage(pg), ar=c.width/c.height;
    // A card photographed upright (phone held portrait) comes out standing;
    // lay it down so it prints landscape like the real card. Such photos
    // have the card's top on the right, so turn it a quarter left; the
    // Left/Right buttons fix a page that was turned the other way.
    if(ar>=1/1.9&&ar<=1/1.3){const r=document.createElement('canvas');r.width=c.height;r.height=c.width;const rg=r.getContext('2d');rg.translate(0,r.height);rg.rotate(-Math.PI/2);rg.drawImage(c,0,0);c=r;ar=c.width/c.height;}
    let w,h,card=false;
    if(ar>=1.3&&ar<=1.9){w=CW;h=CH;card=true;}              // landscape card: exact card size
    else{const f=Math.min(CW/c.width,CH/c.height);w=c.width*f;h=c.height*f;}
    // Keep only a print-size copy (300 dpi): a full photo per card would use
    // hundreds of MB on a phone. A card gets the real card's rounded corners
    // (ID-1 radius 3.18 mm), so desk or finger slivers in the corners of the
    // crop print white, as on the sample.
    const o=document.createElement('canvas');o.width=Math.max(1,Math.round(w));o.height=Math.max(1,Math.round(h));
    const og=o.getContext('2d');og.imageSmoothingQuality='high';
    if(card&&og.roundRect){const r=3.18*(CW/_ID.CW);og.beginPath();og.roundRect(0,0,o.width,o.height,r);og.clip();}
    og.drawImage(c,0,0,o.width,o.height);
    return {c:o,w,h};
  }
  // sheet = {rows:[[front,back],...]} (front & back side by side, one row per
  // copy) or {slots:[page|null,...], duplex:1|2} (two-column grid; the back
  // page, duplex 2, puts each card at the mirror place of its front).
  async function _renderIdSheet(spec,pageSize,orientation){
    const mm={a4:[210,297],letter:[215.9,279.4],a3:[297,420]}[pageSize]||[210,297];
    let [Wm,Hm]=mm; if(orientation==='landscape')[Wm,Hm]=[Hm,Wm];
    const pxmm=300/25.4, W=Math.round(Wm*pxmm), H=Math.round(Hm*pxmm);
    const sheet=document.createElement('canvas'); sheet.width=W; sheet.height=H;
    const g=sheet.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,W,H); g.imageSmoothingQuality='high';
    const CW=85.6*pxmm, CH=53.98*pxmm, gap=17*pxmm, top=9.5*pxmm, rowGap=10*pxmm, left=(W-(2*CW+gap))/2;
    const card=async pg=>{const key=pg;if(!_cardCache.has(key))_cardCache.set(key,_idCard(pg,CW,CH));return _cardCache.get(key);};
    const put=(t,x,y)=>g.drawImage(t.c,x+(CW-t.w)/2,y+(CH-t.h)/2,t.w,t.h);
    if(spec.slots){
      for(let n=0;n<spec.slots.length;n++){const pg=spec.slots[n];if(!pg)continue;
        const col=n%2,row=Math.floor(n/2),y=top+row*(CH+rowGap); if(y+CH>H)break;
        let x=left+col*(CW+gap); if(spec.duplex===2)x=W-x-CW;
        put(await card(pg),x,y);}
    }else{
      for(let r=0;r<spec.rows.length;r++){const y=top+r*(CH+rowGap); if(y+CH>H)break;
        const pair=spec.rows[r];
        if(pair.length===1)put(await card(pair[0]),(W-CW)/2,y);
        else{put(await card(pair[0]),left,y);put(await card(pair[1]),left+CW+gap,y);}}
    }
    return sheet;
  }

  // True when a sample of the page holds only black or white pixels.
  function _isBilevel(c){
    try{const g=c.getContext('2d'),w=c.width,h=c.height,step=Math.max(1,Math.floor(Math.sqrt(w*h/40000)));
      const d=g.getImageData(0,0,w,h).data;
      for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const k=(y*w+x)*4,v=d[k];if((v>8&&v<247)||Math.abs(d[k+1]-v)>8||Math.abs(d[k+2]-v)>8)return false;}
      return true;}catch(e){return false;}
  }

  /* Export cache: each page is rendered and encoded once per look (crop +
     filter + sliders + quality). The download window starts this in the
     background, so by the time Download is pressed most pages are ready, and a
     second download of the same pages is instant. */
  const _imgIds=new WeakMap();let _imgSeq=0;
  const _imgId=o=>{if(!o||typeof o!=='object')return 0;if(!_imgIds.has(o))_imgIds.set(o,++_imgSeq);return _imgIds.get(o);};
  function _exportKey(p,q){return [_imgId(p.croppedImg),_imgId(p.sourceImg),p.previewOnly?1:0,p.dewarped?1:0,p.pdfSource?1:0,p.filter,JSON.stringify(p.adjustments||{}),JSON.stringify(p.cropCorners||0),q].join('|');}
  function _encodedPage(p,q){
    const key=_exportKey(p,q);
    if(p._xp&&p._xp.key===key)return p._xp.promise;
    const promise=(async()=>{const c=await _renderExportPage(p);const bilevel=p.filter==='bw'&&_isBilevel(c),format=bilevel?'PNG':'JPEG';
      const blob=await new Promise(r=>bilevel?c.toBlob(r,'image/png'):c.toBlob(r,'image/jpeg',q));if(!blob)throw new Error('Page encoding failed');
      return {blob,format,width:c.width,height:c.height};})();
    p._xp={key,promise};promise.catch(()=>{if(p._xp&&p._xp.promise===promise)p._xp=null;});
    return promise;
  }
  let _warmGen=0;
  async function _warmExport(){
    const gen=++_warmGen,q=+(document.getElementById('pdfQuality')?.value||0.98);
    for(const p of [...state.pages]){if(gen!==_warmGen||(!busy&&!$('scanDlDialog')?.classList.contains('show')))return;try{await _encodedPage(p,q);}catch(e){}await new Promise(r=>setTimeout(r,0));}
  }

  // Render one page (cropped + filtered) to an image blob.
  async function _renderExportPage(page){
    const source=page.pdfSource?await ScanPdf.exportSource(page):page.previewOnly?await _imageFromBlob((await ScanProcessor.warp(page.sourceImg,page.cropCorners,{rectify:!!page.autoProfile,dewarp:page.dewarped?'force':false})).blob):page.croppedImg;
    try{return await _renderFiltered(source,page.filter,page.adjustments);}finally{if(page.pdfSource&&source instanceof HTMLCanvasElement)source.width=source.height=1;}
  }
  async function _pageToBlob(page, format) {
    const c = await _renderExportPage(page);
    return await new Promise(r => c.toBlob(r, 'image/' + format, format === 'jpeg' ? 0.92 : 1.0));
  }

  // Strip illegal filename characters and any extension the user typed.
  function _sanitizeBaseName(name, fallback) {
    const cleaned = (name || '').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\.(jpe?g|png|zip)$/i, '');
    return cleaned || fallback;
  }

  // Ask for a file name with the site's own Save As dialog (it sits above the
  // editor). Returns a clean base name without extension, or null if cancelled.
  // Same Save As window, with its button reading "Share" while sharing.
  function _askShareName(fallback, ext) {
    const pr = _askFileName(fallback, ext), b = document.getElementById('cmFnameDl');
    if (b) { const t = b.textContent; b.textContent = 'Share'; pr.finally(() => { b.textContent = t; }); }
    return pr;
  }
  async function _askFileName(fallback, ext) {
    let chosen;
    if (window.CMFilename) chosen = await CMFilename.prompt(`${fallback}.${ext}`);
    else chosen = window.prompt('File name:', fallback);
    if (chosen === null || chosen === undefined) return null;
    return _sanitizeBaseName(String(chosen).replace(new RegExp('\\.' + ext + '$', 'i'), ''), fallback);
  }
  function _defaultBaseName() { return 'PDFdukan.com_' + new Date().toISOString().slice(0, 10); }
  function _downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    // data-cmf: the name was already chosen, so the global Save As hook skips it.
    a.href = url; a.download = filename; a.dataset.cmf = '1'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  // Images: one page downloads as a single image; several pages go into ONE
  // ZIP ("<name>_01.jpg", "<name>_02.jpg"…), because browsers block a burst of
  // separate automatic downloads.
  async function exportAsImages(format = 'jpeg', forceZip = false, mode) {
    if (busy) return;
    if (!state.pages.length) { toast('No pages to export', 'error'); return; }
    const ext = format === 'jpeg' ? 'jpg' : format;
    if (mode === 'share') return _shareImages(format, ext);
    const units = _imageUnits(format), N = units.length;
    const zipped = forceZip || N > 1;
    const base = await _askFileName(_defaultBaseName(), zipped ? 'zip' : ext);
    if (base === null) return;
    showProcessing(zipped ? `Packaging ${N} ${ext.toUpperCase()} image${N > 1 ? 's' : ''}…` : 'Preparing download…');
    try {
      if (!zipped) {
        _downloadBlob(await units[0](), `${base}.${ext}`);
        hideProcessing(); toast('Image downloaded ✓', 'success'); return;
      }
      const zip = new JSZip(), pad = Math.max(2, String(N).length);
      for (let i = 0; i < N; i++) {
        $('scanBusyText').textContent = `Preparing image ${i + 1} / ${N}`;
        zip.file(`${base}_${String(i + 1).padStart(pad, '0')}.${ext}`, await units[i]());
      }
      _downloadBlob(await zip.generateAsync({ type: 'blob' }), `${base}.zip`);
      hideProcessing(); toast(`${N} image${N > 1 ? 's' : ''} downloaded as ${base}.zip ✓`, 'success');
    } catch (e) {
      hideProcessing(); console.error('Image export error:', e); toast('Image export failed. Please try again.', 'error');
    }
  }
  function exportAsZIP() { return exportAsImages('jpeg', true); }

  /* ── SHARE ────────────────────────────────────────────────────
     Share opens the phone's own share menu (WhatsApp, Gmail, Drive, Bluetooth…)
     with the finished file attached (Web Share API). Images go as separate JPGs,
     because chat apps do not open ZIP files. A browser without file sharing
     (e.g. Firefox, Chrome on Linux) downloads the file and offers WhatsApp Web
     and Gmail, where the user attaches it: websites cannot attach files there. */
  const _pad = n => Math.max(2, String(n).length);
  async function _shareImages(format, ext) {
    const units = _imageUnits(format), n = units.length;
    const base = await _askShareName(_defaultBaseName(), ext);
    if (base === null) return;
    showProcessing(n > 1 ? `Preparing ${n} images…` : 'Preparing image…');
    try {
      const items = [];
      for (let i = 0; i < n; i++) {
        $('scanBusyText').textContent = n > 1 ? `Preparing image ${i + 1} / ${n}` : 'Preparing image…';
        items.push({ blob: await units[i](), name: n > 1 ? `${base}_${String(i + 1).padStart(_pad(n), '0')}.${ext}` : `${base}.${ext}` });
      }
      hideProcessing(); _shareFiles(items, n > 1 ? 'images' : 'image', base);
    } catch (e) { hideProcessing(); console.error('Image share error:', e); toast('Could not prepare the images. Please try again.', 'error'); }
  }
  function _filesFor(items) {
    return items.map(it => new File([it.blob], it.name, { type: it.blob.type || (/\.pdf$/i.test(it.name) ? 'application/pdf' : 'image/jpeg') }));
  }
  function _canShare(files) { try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files })); } catch (e) { return false; } }
  async function _shareFiles(items, kind, base) {
    const files = _filesFor(items);
    if (!_canShare(files)) { _shareFallback(items, kind, base); return; }
    try { await navigator.share({ files, title: items.length === 1 ? items[0].name : `${items.length} scanned pages` }); }
    catch (e) {
      if (e && e.name === 'AbortError') return;                                    // share menu closed
      if (e && e.name === 'NotAllowedError') { _shareSheet(items, kind, base, true); return; } // needs a fresh tap
      _shareFallback(items, kind, base);
    }
  }
  // The file took a few seconds to build, so the browser wants one more tap
  // before it opens the share menu (or the browser cannot share files at all).
  function _shareSheet(items, kind, base, ready) {
    let m = document.getElementById('scanShareSheet');
    if (!m) { m = document.createElement('div'); m.id = 'scanShareSheet'; m.className = 'sdl-backdrop'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'sshTitle'); document.body.appendChild(m);
      m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-ssh="close"]')) m.classList.remove('show'); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && m.classList.contains('show')) m.classList.remove('show'); }); }
    const label = kind === 'PDF' ? 'PDF' : kind;
    const subject = encodeURIComponent(items.length === 1 ? items[0].name : `${base || 'Scan'} (${items.length} pages)`);
    const wa = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#25d366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/><path fill="#fff" d="M8.3 7.2c.2-.4.4-.4.7-.4h.5c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.8.9c.3.1.5.2.5.3.1.2.1.8-.2 1.5-.3.7-1.5 1.3-2 1.4-.5 0-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4z"/></svg>';
    const gm = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#ea4335" d="M3 6.5 12 13l9-6.5V18a1.5 1.5 0 0 1-1.5 1.5H17v-8l-5 3.6-5-3.6v8H4.5A1.5 1.5 0 0 1 3 18z"/><path fill="#c5221f" d="M3 6.5V6a1.5 1.5 0 0 1 2.4-1.2L12 9.6l6.6-4.8A1.5 1.5 0 0 1 21 6v.5L12 13z"/></svg>';
    m.innerHTML = '<div class="sdl-panel"><div class="sdl-head"><h2 id="sshTitle">' + (ready ? (kind === 'images' ? 'Your images are ready' : `Your ${label} is ready`) : 'Send your file') + '</h2><button type="button" class="sdl-x" aria-label="Close" data-ssh="close">&#10005;</button></div>' +
      (ready
        ? '<p class="sdl-msg">Tap Share to choose WhatsApp, Gmail or any other app.</p><div class="sdl-foot"><span></span><div class="sdl-acts"><button type="button" class="sdl-share" data-ssh="save">Download</button><button type="button" class="sdl-dl" data-ssh="share">Share</button></div></div>'
        : '<p class="sdl-msg">This browser can\'t open the share menu, so the file was downloaded. Open WhatsApp or Gmail below and attach the downloaded file.</p>' +
          '<div class="sdl-apps"><a class="sdl-app" href="https://web.whatsapp.com/" target="_blank" rel="noopener">' + wa + 'WhatsApp</a><a class="sdl-app" href="https://mail.google.com/mail/?view=cm&fs=1&su=' + subject + '" target="_blank" rel="noopener">' + gm + 'Gmail</a><a class="sdl-app" href="mailto:?subject=' + subject + '">Email app</a></div>');
    m.querySelector('[data-ssh="share"]')?.addEventListener('click', async () => {
      m.classList.remove('show');
      try { await navigator.share({ files: _filesFor(items), title: items.length === 1 ? items[0].name : `${items.length} scanned pages` }); }
      catch (e) { if (!e || e.name !== 'AbortError') _shareFallback(items, kind, base); }
    });
    m.querySelector('[data-ssh="save"]')?.addEventListener('click', () => { m.classList.remove('show'); _saveItems(items, base); });
    m.classList.add('show'); setTimeout(() => m.querySelector('.sdl-dl,.sdl-app')?.focus(), 30);
  }
  async function _saveItems(items, base) {
    if (items.length === 1) { _downloadBlob(items[0].blob, items[0].name); return; }
    if (typeof JSZip === 'undefined') { items.forEach(it => _downloadBlob(it.blob, it.name)); return; }
    const zip = new JSZip(); items.forEach(it => zip.file(it.name, it.blob));
    _downloadBlob(await zip.generateAsync({ type: 'blob' }), `${base || _defaultBaseName()}.zip`);
  }
  async function _shareFallback(items, kind, base) {
    try { await _saveItems(items, base); } catch (e) { console.error('Save error:', e); }
    _shareSheet(items, kind, base, false);
  }


  function showProcessing(message){
    busy=true;$('scanStageBusy').hidden=false;$('scanBusyText').textContent=message||'Processing…';
    $('scanTools').inert=true;$('scanPageList').inert=true;$('scanConfirm').disabled=true;$('scanOriginalImages').disabled=true;$('scanCancelCrop').disabled=true;
  }
  function hideProcessing(){
    busy=false;$('scanStageBusy').hidden=true;$('scanTools').inert=state.screen==='crop';$('scanPageList').inert=false;$('scanConfirm').disabled=false;$('scanOriginalImages').disabled=false;$('scanCancelCrop').disabled=false;_updateAutoStatus();
  }
  return {init,handleFiles,showScreen,showProcessing,hideProcessing,exportAsPDF,exportAsZIP};
})();
window.ScannerApp=ScannerApp;
document.addEventListener('DOMContentLoaded',()=>ScannerApp.init());
