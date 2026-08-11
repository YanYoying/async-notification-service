const labels={sent:'Enviadas',queued:'Na fila',processing:'Processando',retrying:'Em retry',failed:'Falhas'};
const fmt=d=>new Date(d).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
async function retry(id){await fetch(`/api/notifications/${id}/retry`,{method:'POST'});load()}
async function load(){
  try{
    const [stats,items]=await Promise.all([fetch('/api/stats').then(r=>r.json()),fetch('/api/notifications').then(r=>r.json())]);
    const cards=[['Fila',stats.queues.work],['Retries',stats.queues.retry],['DLQ',stats.queues.dead],['Enviadas',stats.statuses.sent||0],['Workers',stats.consumers]];
    document.querySelector('#cards').innerHTML=cards.map(([l,n])=>`<article class="card"><span>${l}</span><strong>${n}</strong></article>`).join('');
    document.querySelector('#rows').innerHTML=items.length?items.map(n=>`<tr><td>${esc(n.event_type)}</td><td class="channel">${n.channel}</td><td>${esc(n.recipient)}</td><td><span class="badge ${n.status}">${labels[n.status]||n.status}</span></td><td>${n.attempts}</td><td>${fmt(n.created_at)}</td><td>${n.status==='failed'?`<button onclick="retry('${n.id}')">Reenviar</button>`:''}</td></tr>`).join(''):'<tr><td colspan="7" class="empty">Nenhuma notificação ainda</td></tr>';
  }catch(e){console.error(e)}
}
function esc(s){const e=document.createElement('div');e.textContent=s;return e.innerHTML}
load();setInterval(load,5000);
