// ---------- Config: troque pelos dados reais da Paola ----------
const WHATSAPP_NUMBER = "5547992008476"; // formato: 55 + DDD + número, sem espaços/símbolos

// ---------- Mobile nav toggle ----------
const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.querySelector(".nav-links");
if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    navLinks.classList.toggle("open");
  });
  navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => navLinks.classList.remove("open"));
  });
}

// ---------- Botões flutuantes: só aparecem após rolar um pouco ----------
// (evita tampar o texto do hero logo na primeira dobra no mobile)
const floatButtons = document.querySelectorAll(".wa-float, .ig-float");
if (floatButtons.length) {
  const toggleFloatButtons = () => {
    const show = window.scrollY > 280;
    floatButtons.forEach((btn) => btn.classList.toggle("is-visible", show));
  };
  toggleFloatButtons();
  window.addEventListener("scroll", toggleFloatButtons, { passive: true });
}

// ---------- Portfolio filter ----------
const filterButtons = document.querySelectorAll(".filter-btn");
const portfolioItems = document.querySelectorAll(".portfolio-item");
if (filterButtons.length) {
  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      filterButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const category = btn.dataset.filter;
      portfolioItems.forEach((item) => {
        const match = category === "todos" || item.dataset.category === category;
        item.hidden = !match;
      });
    });
  });
}

// ---------- Contact form -> WhatsApp ----------
const contactForm = document.querySelector("#contact-form");
if (contactForm) {
  contactForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const nome = contactForm.nome.value.trim();
    const servico = contactForm.servico.value;
    const mensagem = contactForm.mensagem.value.trim();

    const texto =
      `Olá, Paola! Meu nome é ${nome}.` +
      `\nTenho interesse em: ${servico}.` +
      (mensagem ? `\n\n${mensagem}` : "");

    const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(texto)}`;
    window.open(url, "_blank");
  });
}

// ---------- Active nav link ----------
const currentPage = window.location.pathname.split("/").pop() || "index.html";
document.querySelectorAll(".nav-links a").forEach((link) => {
  if (link.getAttribute("href") === currentPage) {
    link.classList.add("active");
  }
});
