/* Replaces the claude.ai built-ins with Firebase, so the page runs on GitHub Pages.
   Sign-in: email + password. Data: Firestore. Photos: shrunk and stored inside the documents. */
(function(){
  'use strict';
  var C=window.APP_CONFIG||{}, fb=window.firebase;
  var low=function(x){ return String(x||'').trim().toLowerCase(); };
  var owner=low(C.ownerEmail), partner=low(C.partnerEmail);
  var css=document.createElement('style');
  css.textContent='#login{position:fixed;inset:0;z-index:90;display:grid;place-items:center;padding:1.2rem;background:radial-gradient(60% 50% at 50% 30%,#4a2038,#120d16);color:#f0e5e5;text-align:center;overflow:auto}'
   +'#login .box{max-width:24rem;width:100%}#login h2{font:700 clamp(2.6rem,12vw,3.6rem)/1.05 var(--display);margin:.3rem 0}#login p{color:#d8c8d9;margin:.3rem 0 1.2rem}'
   +'#login input{width:100%;margin:0 0 .6rem;padding:.8rem 1rem;border-radius:12px;border:1px solid #6b5a74;background:#1d1626;color:#f0e5e5;font-size:1rem}'
   +'#login button{width:100%;min-height:52px;border-radius:14px;border:0;background:#c4466a;color:#fff;font:700 1.6rem/1 var(--display);cursor:pointer}'
   +'#login .err{color:#f0a0b0;min-height:1.4rem;font-size:.9rem;margin:.6rem 0 0}#login svg{width:3rem;height:3rem;fill:#f0be8a}'
   +'#login .who2{display:grid;grid-template-columns:1fr 1fr;gap:.7rem;margin-bottom:1rem}#login .who2 button{background:#3f5f80}#login .who2 button+button{background:#9a2848}#login form{margin-top:.2rem}'
   +'.signout{background:none;border:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit;opacity:.7}';
  document.head.appendChild(css);

  function setupError(msg){
    var d=document.createElement('div'); d.id='login';
    d.innerHTML='<div class="box"><h2>Almost there</h2><p></p></div>'; d.querySelector('p').textContent=msg; document.body.appendChild(d);
  }
  if(!fb||!C.firebase||/PASTE_HERE/.test(JSON.stringify(C.firebase))){
    window.claude={use:function(){ return new Promise(function(){}); }};
    document.addEventListener('DOMContentLoaded',function(){ setupError('Open config.js and paste your Firebase details in, then reload. The steps are in README.md.'); });
    return;
  }
  fb.initializeApp(C.firebase);
  var auth=fb.auth(), fs=fb.firestore();

  var signed=null;
  var ready=new Promise(function(res){
    var shown=false;
    auth.onAuthStateChanged(function(u){
      var e=u&&low(u.email);
      if(u&&(e===owner||e===partner)){ signed=u; var l=document.getElementById('login'); if(l) l.remove(); addSignOut(); res(u); return; }
      if(u){ auth.signOut(); }
      if(!shown||!document.getElementById('login')){ shown=true; showLogin(u?'This account is not one of the two allowed ones.':''); }
    });
  });
  function showLogin(msg){
    function mk(){
      if(document.getElementById('login')) return;
      var d=document.createElement('div'); d.id='login';
      d.innerHTML='<div class="box"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg><h2>Our little corner</h2><p>Only two people live here. Who is coming in?</p>'
        +'<div class="who2"><button type="button" data-w="o">Talha</button><button type="button" data-w="p">Tonny</button></div>'
        +'<form hidden><input id="lgP" type="password" autocomplete="current-password" placeholder="Your password" required><button type="submit">Come in</button></form><p class="err" role="alert"></p></div>';
      document.body.appendChild(d);
      var who=null, form=d.querySelector('form'), err=d.querySelector('.err');
      err.textContent=msg||'';
      d.querySelectorAll('.who2 button').forEach(function(b){ b.addEventListener('click',function(){
        who=b.dataset.w; form.hidden=false; d.querySelectorAll('.who2 button').forEach(function(x){ x.style.outline=x===b?'3px solid #f0be8a':'none'; }); d.querySelector('#lgP').focus();
      }); });
      form.addEventListener('submit',function(ev){
        ev.preventDefault(); err.textContent='';
        auth.signInWithEmailAndPassword(who==='o'?C.ownerEmail:C.partnerEmail,d.querySelector('#lgP').value).catch(function(){ err.textContent='That password did not work.'; });
      });
    }
    if(document.body) mk(); else document.addEventListener('DOMContentLoaded',mk);
  }
  function addSignOut(){
    var f=document.querySelector('.foot .in'); if(!f||f.querySelector('.signout')) return;
    var b=document.createElement('button'); b.type='button'; b.className='signout label'; b.textContent='Sign out';
    b.style.marginTop='1rem'; b.addEventListener('click',function(){ auth.signOut().then(function(){ location.reload(); }); });
    f.appendChild(b);
  }

  /* database: Firestore already has the same calls the page uses; add acquire() */
  var db={
    collection:function(p){ return fs.collection(p); },
    doc:function(p){
      var ref=fs.doc(p);
      ref.acquire=function(o){
        return fs.runTransaction(function(tx){
          return tx.get(ref).then(function(sn){
            var l=sn.exists&&sn.data()._lease, now=Date.now();
            if(l&&l.until>now&&l.holder!==o.holder) return {acquired:false};
            tx.set(ref,{_lease:{holder:o.holder,until:now+(o.ttlMs||30000)}},{merge:true}); return {acquired:true,holder:o.holder};
          });
        });
      };
      return ref;
    }
  };

  /* photos: shrink hard and keep the picture inside the document (free plan has no file storage) */
  function toDataUrl(blob){
    return createImageBitmap(blob).then(function(bmp){
      var max=1100, q=.72, sc=Math.min(1,max/Math.max(bmp.width,bmp.height));
      var c=document.createElement('canvas'); c.width=Math.round(bmp.width*sc); c.height=Math.round(bmp.height*sc);
      c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
      var u=c.toDataURL('image/jpeg',q);
      while(u.length>850000&&q>.3){ q-=.1; u=c.toDataURL('image/jpeg',q); }
      if(u.length>950000) throw {code:'too_large'};
      return u;
    });
  }
  var assets={
    upload:function(blob){ return toDataUrl(blob).then(function(u){ return {id:u,url:u,sizeBytes:u.length,contentType:'image/jpeg'}; }); },
    delete:function(){ return Promise.resolve(); }
  };
  var user={
    id:function(){ return Promise.resolve(signed&&signed.uid); },
    isOwner:function(){ return Promise.resolve(!!signed&&low(signed.email)===owner); },
    can:function(){ return Promise.resolve(true); },
    canEdit:function(){ return Promise.resolve(!!signed&&low(signed.email)===owner); }
  };
  window.claude={use:function(name){
    return ready.then(function(){ return name==='db'?db:(name==='assets'?assets:(name==='user'?user:null)); });
  }};
})();
