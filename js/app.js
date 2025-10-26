
// Simple IndexedDB helper
const DB_NAME = 'gestorDB';
const DB_VER = 1;
let db;

function openDB(){
  return new Promise((res,rej)=>{
    const rq = indexedDB.open(DB_NAME, DB_VER);
    rq.onupgradeneeded = e => {
      const idb = e.target.result;
      if(!idb.objectStoreNames.contains('users')){
        idb.createObjectStore('users', {keyPath: 'email'});
      }
      if(!idb.objectStoreNames.contains('products')){
        idb.createObjectStore('products', {keyPath: 'id', autoIncrement: true});
      }
      if(!idb.objectStoreNames.contains('sales')){
        idb.createObjectStore('sales', {keyPath: 'id', autoIncrement: true});
      }
    };
    rq.onsuccess = e => { db = e.target.result; res(db); };
    rq.onerror = e => rej(e);
  });
}

function tx(storeName, mode='readonly') {
  const t = db.transaction(storeName, mode);
  return t.objectStore(storeName);
}

async function addItem(store, item) {
  return new Promise((res,rej)=>{
    const s = tx(store,'readwrite');
    const r = s.add(item);
    r.onsuccess = ()=> res(r.result);
    r.onerror = e => rej(e);
  });
}
async function putItem(store, item) {
  return new Promise((res,rej)=>{
    const s = tx(store,'readwrite');
    const r = s.put(item);
    r.onsuccess = ()=> res(r.result);
    r.onerror = e => rej(e);
  });
}
async function getAll(store) {
  return new Promise((res,rej)=>{
    const s = tx(store);
    const r = s.getAll();
    r.onsuccess = ()=> res(r.result || []);
    r.onerror = e => rej(e);
  });
}
async function deleteItem(store, key) {
  return new Promise((res,rej)=>{
    const s = tx(store,'readwrite');
    const r = s.delete(key);
    r.onsuccess = ()=> res();
    r.onerror = e => rej(e);
  });
}

// Simple hash (not cryptographically secure) for local password obfuscation
function simpleHash(str){
  let h=0; for(let i=0;i<str.length;i++){h=(h<<5)-h+str.charCodeAt(i); h |=0;} return h.toString(16);
}

// UI helpers
const qs = (s,el=document)=> el.querySelector(s);
const qsa = (s,el=document)=> el.querySelectorAll(s);
function show(id){ qs(id).style.display='block'; }
function hide(id){ qs(id).style.display='none'; }

async function init(){
  await openDB();
  bindEvents();
  // register service worker
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('service-worker.js').catch(()=>{});
  }
  // show login or app
  const users = await getAll('users');
  if(users.length===0){
    show('#register-section');
  } else {
    show('#login-section');
  }
}

function bindEvents(){
  qs('#register-form').addEventListener('submit', async (e)=>{
    e.preventDefault();
    const name = qs('#reg-name').value.trim();
    const email = qs('#reg-email').value.trim();
    const pass = qs('#reg-pass').value;
    if(!name||!email||!pass){ alert('Preencha todos os campos'); return; }
    const users = await getAll('users');
    if(users.find(u=>u.email===email)){ alert('Email já existe no dispositivo'); return; }
    await addItem('users', {email, name, passHash: simpleHash(pass)});
    alert('Conta criada. Faça login.');
    hide('#register-section'); show('#login-section');
  });

  qs('#login-form').addEventListener('submit', async (e)=>{
    e.preventDefault();
    const email = qs('#login-email').value.trim();
    const pass = qs('#login-pass').value;
    const users = await getAll('users');
    const u = users.find(x=>x.email===email && x.passHash===simpleHash(pass));
    if(!u){ alert('Credenciais inválidas'); return; }
    qs('#user-name').textContent = u.name;
    hide('#login-section'); show('#app-section'); loadApp();
    qs('#logout-btn').style.display = 'inline-block';
  });

  qs('#add-product-form').addEventListener('submit', async (e)=>{
    e.preventDefault();
    const nome = qs('#p-name').value.trim();
    const custo = parseFloat(qs('#p-cost').value);
    const venda = parseFloat(qs('#p-price').value);
    const qty = parseInt(qs('#p-qty').value);
    if(!nome || isNaN(custo)|| isNaN(venda)|| isNaN(qty)){ alert('Dados inválidos'); return; }
    await addItem('products', {name:nome, cost:custo, price:venda, qty:qty});
    qs('#add-product-form').reset();
    loadApp();
  });

  qs('#export-btn').addEventListener('click', async ()=>{
    const products = await getAll('products');
    const sales = await getAll('sales');
    const payload = {version:1, products, sales, exportedAt: new Date().toISOString()};
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'gestor_backup.json'; document.body.appendChild(a); a.click();
    a.remove(); URL.revokeObjectURL(url);
    alert('Backup gerado (arquivo salvo em Downloads).');
  });

  qs('#import-file').addEventListener('change', async (e)=>{
    const f = e.target.files[0];
    if(!f) return;
    const text = await f.text();
    try{
      const data = JSON.parse(text);
      if(data.products) {
        const cur = await getAll('products');
        for(const p of cur) await deleteItem('products', p.id);
        for(const p of data.products) { delete p.id; await addItem('products', p); }
      }
      if(data.sales){
        const curS = await getAll('sales');
        for(const s of curS) await deleteItem('sales', s.id);
        for(const s of data.sales){ delete s.id; await addItem('sales', s); }
      }
      alert('Importação concluída.');
      loadApp();
    }catch(err){ alert('Erro ao importar: formato inválido'); }
  });

  qs('#logout-btn').addEventListener('click', ()=>{
    hide('#app-section'); show('#login-section');
    qs('#logout-btn').style.display = 'none';
  });
}

async function loadApp(){
  const products = await getAll('products');
  renderProducts(products);
  renderCards(products);
}

function renderProducts(products){
  const tbody = qs('#products-tbody'); tbody.innerHTML='';
  for(const p of products){
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${p.name}</td>
      <td>${p.cost.toFixed(2)}</td>
      <td>${p.price.toFixed(2)}</td>
      <td>${p.qty}</td>
      <td>${((p.price-p.cost)*p.qty).toFixed(2)}</td>
      <td>
        <button class="action-btn" data-id="${p.id}" data-act="edit">Editar</button>
        <button class="action-btn" data-id="${p.id}" data-act="del">Remover</button>
      </td>`;
    tbody.appendChild(tr);
  }
  // bind actions
  qsa('.action-btn').forEach(btn=>{
    btn.addEventListener('click', async (e)=>{
      const id = Number(btn.dataset.id);
      const act = btn.dataset.act;
      if(act==='del'){
        if(confirm('Confirma remoção?')){
          await deleteItem('products', id);
          loadApp();
        }
      } else if(act==='edit'){
        const products = await getAll('products');
        const p = products.find(x=>x.id===id);
        if(!p) return;
        const nome = prompt('Nome', p.name);
        const cost = parseFloat(prompt('Custo', p.cost));
        const price = parseFloat(prompt('Preço venda', p.price));
        const qty = parseInt(prompt('Quantidade', p.qty));
        if(nome && !isNaN(cost) && !isNaN(price) && !isNaN(qty)){
          p.name=nome; p.cost=cost; p.price=price; p.qty=qty;
          await putItem('products', p);
          loadApp();
        } else alert('Dados inválidos');
      }
    });
  });
}

function renderCards(products){
  const totalQty = products.reduce((s,p)=>s+p.qty,0);
  const capital = products.reduce((s,p)=>s + (p.cost*p.qty),0);
  const revenue = products.reduce((s,p)=>s + (p.price*p.qty),0);
  const profit = revenue - capital;
  qs('#card-stock').textContent = totalQty;
  qs('#card-capital').textContent = capital.toFixed(2);
  qs('#card-revenue').textContent = revenue.toFixed(2);
  qs('#card-profit').textContent = profit.toFixed(2);
}

// init when DOM ready
document.addEventListener('DOMContentLoaded', init);
