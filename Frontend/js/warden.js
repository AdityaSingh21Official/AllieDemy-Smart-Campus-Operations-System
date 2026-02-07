async function loadOutings() {
  const res = await fetch("http://localhost:3000/api/warden/outings");
  const outings = await res.json();

  const box = document.getElementById("requestsContainer");
  box.innerHTML = "";

  outings.forEach((o) => {
    box.innerHTML += `
      <div class="request-card bg-white border rounded-lg p-4">
        <p><b>${o.Sname}</b> → ${o.destination}</p>
        <p>${o.outingDate} · ${o.OutingTime}</p>
        <div class="flex gap-2 mt-3">
          <button onclick="decide(${o.Oid}, 'approved')" class="bg-green-600 text-white px-3 py-1 rounded">Approve</button>
          <button onclick="decide(${o.Oid}, 'rejected')" class="bg-red-600 text-white px-3 py-1 rounded">Reject</button>
        </div>
      </div>
    `;
  });
}

async function decide(oid, decision) {
  await fetch("http://localhost:3000/api/warden/decision", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ oid, decision }),
  });

  loadOutings();
}

loadOutings();
