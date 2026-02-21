const form = document.getElementById("outingForm");

if (form) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const outingCategory = document.getElementById("category").value;
    const outingDate = document.getElementById("date").value;
    const destination = document.getElementById("destination").value;

    const outingTime = document.querySelector(
      'input[name="timeSlot"]:checked',
    ).value;

    const res = await fetch("http://localhost:3000/api/outing/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        destination,
        outingTime,
        outingCategory,
        outingDate,
      }),
    });

    const data = await res.json();

    if (res.ok) {
      document.getElementById("successMessage").classList.remove("hidden");
      setTimeout(() => {
        window.location.href = "outing-status.html";
      }, 1500);
    } else {
      alert(data.msg || "Outing request failed");
    }
  });
}
