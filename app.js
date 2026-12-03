import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// ---------- Configuration ----------
const SB_URL = "https://goceasaevwwxrgxrovmg.supabase.co";
const SB_CLE = "sb_publishable_Mnmx33Z16HwuZEJfPAaZIw_UG4FchtU";
const VAPID = "BBoPB_5U3nDxMRTNTJ_9K7fzvm36lfqYCLjMpVhrkU5i7KJH0xK_cv8rErRx5HAqx0Wia8QeP4VsjBTh7OFxIVU";
const F = `${SB_URL}/functions/v1`;

const sb = createClient(SB_URL, SB_CLE, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

// ---------- Préférences d'affichage (enregistrées sur ce téléphone) ----------
const PREFS_DEF = { theme: "auto", taille: "normal", demarrage: "avis", faceid: true };
const prefs = { ...PREFS_DEF, ...JSON.parse(localStorage.getItem("meute:prefs") || "{}") };
const sombreSysteme = window.matchMedia("(prefers-color-scheme: dark)");
function appliquerPrefs() {
  const sombre = prefs.theme === "sombre" || (prefs.theme === "auto" && sombreSysteme.matches);
  document.documentElement.dataset.theme = sombre ? "sombre" : "clair";
  document.documentElement.dataset.taille = prefs.taille;
  document.querySelector('meta[name="theme-color"]').setAttribute("content", sombre ? "#151412" : "#EFE7DA");
}
function enregistrerPrefs() {
  localStorage.setItem("meute:prefs", JSON.stringify(prefs));
  appliquerPrefs();
}
sombreSysteme.addEventListener?.("change", appliquerPrefs);
appliquerPrefs();

// ---------- Petits outils ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const estIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const estMobile = estIOS || /android/i.test(navigator.userAgent);
const installee = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

const etat = {
  session: null,
  moi: null, // { prenom, email }
  vue: "avis",
  comptes: [],
  lieux: [],
  avis: [],
  commentaires: [],
  compteChoisi: null,
  compteStats: null,
  histo: { page: 0, type: "tous", resto: "" },
  derniereVueActivite: Number(localStorage.getItem("meute:vu-activite") || 0),
};

function toast(msg, erreur = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast" + (erreur ? " erreur" : "");
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), erreur ? 5000 : 2600);
}

const nf = new Intl.NumberFormat("fr-FR");
const n = (x) => (x == null ? "–" : nf.format(Math.round(x)));
function dateCourte(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
function ilYa(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 7 * 86400) return new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" });
  return dateCourte(iso);
}
const etoiles = (k) => "★".repeat(k || 0) + "☆".repeat(Math.max(0, 5 - (k || 0)));

/** Rend le HTML des bots (style Telegram : b, i, a, code + retours à la ligne) sans risque. */
function htmlSur(source) {
  const doc = new DOMParser().parseFromString(`<div>${String(source ?? "").replace(/\n/g, "<br>")}</div>`, "text/html");
  const OK = new Set(["B", "STRONG", "I", "EM", "A", "BR", "CODE", "U"]);
  const nettoyer = (el) => {
    for (const enfant of [...el.childNodes]) {
      if (enfant.nodeType === 3) continue;
      if (enfant.nodeType !== 1 || !OK.has(enfant.tagName)) {
        enfant.replaceWith(...(enfant.nodeType === 1 ? [...enfant.childNodes] : []));
        continue;
      }
      const href = enfant.getAttribute("href");
      for (const a of [...enfant.attributes]) enfant.removeAttribute(a.name);
      if (enfant.tagName === "A" && href && /^https?:\/\//.test(href)) {
        enfant.setAttribute("href", href);
        enfant.setAttribute("target", "_blank");
        enfant.setAttribute("rel", "noopener");
      }
      nettoyer(enfant);
    }
  };
  const racine = doc.body.firstChild;
  nettoyer(racine);
  return racine.innerHTML;
}

function attente(texte) {
  return `<div class="attente"><div class="roue"></div><div>${esc(texte)}</div></div>`;
}
function vide(texte) {
  return `<div class="vide"><img src="icons/patte.svg" alt="" style="width:30px;opacity:.25;display:block;margin:0 auto 8px">${esc(texte)}</div>`;
}

async function occupe(bouton, fn) {
  const avant = bouton.innerHTML;
  bouton.disabled = true;
  bouton.innerHTML = `<span class="roue"></span>${avant}`;
  try {
    return await fn();
  } finally {
    bouton.disabled = false;
    bouton.innerHTML = avant;
  }
}

/** Appel aux fonctions Supabase avec le jeton de connexion. */
async function api(chemin, corps = {}, delai = 150_000) {
  const { data } = await sb.auth.getSession();
  const jeton = data.session?.access_token;
  const r = await fetch(`${F}/${chemin}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SB_CLE, ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify(corps),
    signal: AbortSignal.timeout(delai),
  }).catch((e) => {
    throw new Error(e.name === "TimeoutError" ? "Ça prend trop de temps, réessaie dans un moment." : "Pas de connexion internet ?");
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `Erreur ${r.status}`);
  return j;
}
const avisApi = (action, corps) => api("avis-bot/app", { action, ...corps });
const instaApi = (action, corps) => api("meute-app?job=insta", { action, ...corps });

// ---------- Écrans ----------
function montrer(id) {
  for (const e of ["ecran-installer", "ecran-connexion", "ecran-nouveau-mdp"]) $("#" + e).hidden = e !== id;
  $("#app").hidden = id !== "app";
}

async function demarrer() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
    // Nouvelle version installée : on recharge une fois pour l'afficher
    let recharge = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (recharge) return;
      recharge = true;
      location.reload();
    });
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.type === "aller") aller(new URL(e.data.url).hash.slice(1) || "avis");
    });
  }

  sb.auth.onAuthStateChange((evt, session) => {
    if (evt === "PASSWORD_RECOVERY") return montrer("ecran-nouveau-mdp");
    if (evt === "SIGNED_OUT") {
      etat.session = null;
      montrer("ecran-connexion");
    }
    if (evt === "TOKEN_REFRESHED") etat.session = session;
  });

  // Sur téléphone, l'app doit être installée sur l'écran d'accueil
  if (estMobile && !installee() && !sessionStorage.getItem("meute:safari")) {
    montrer("ecran-installer");
    if (!estIOS) $(".etapes").innerHTML = `<li><span class="num">1</span><div>Ouvre le menu <b>⋮</b> du navigateur et choisis <b>Installer l'application</b> (ou <b>Ajouter à l'écran d'accueil</b>).</div></li><li><span class="num">2</span><div>Ouvre <b>La Meute</b> depuis l'icône sur ton écran d'accueil.</div></li>`;
    return;
  }

  const { data } = await sb.auth.getSession();
  if (location.hash.includes("type=recovery")) return; // géré par PASSWORD_RECOVERY
  if (!data.session) return montrer("ecran-connexion");
  // Session retrouvée : Face ID avant d'afficher quoi que ce soit
  await faceIdAuLancement();
  await entrer(data.session);
}

$("#continuer-safari").onclick = () => {
  sessionStorage.setItem("meute:safari", "1");
  demarrer();
};

// ---------- Connexion ----------
let modeConnexion = "connexion";
for (const b of $$("#ecran-connexion .onglets-mini button")) {
  b.onclick = () => {
    modeConnexion = b.dataset.mode;
    $$(".onglets-mini button").forEach((x) => x.classList.toggle("actif", x === b));
    $("#btn-connexion").textContent = modeConnexion === "connexion" ? "Se connecter" : "Créer mon compte";
    $("#aide-inscription").hidden = modeConnexion !== "inscription";
    $("#form-connexion [name=password]").autocomplete = modeConnexion === "connexion" ? "current-password" : "new-password";
    $("#erreur-connexion").hidden = true;
  };
}

$("#form-connexion").onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const email = String(f.get("email")).trim().toLowerCase();
  const password = String(f.get("password"));
  const err = $("#erreur-connexion");
  err.hidden = true;
  await occupe($("#btn-connexion"), async () => {
    try {
      if (modeConnexion === "inscription") await api("meute-app?job=inscription", { email, password }, 30_000);
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(/invalid/i.test(error.message) ? "Email ou mot de passe incorrect." : error.message);
      await entrer(data.session);
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
    }
  });
};

$("#mdp-oublie").onclick = async () => {
  const email = String($("#form-connexion [name=email]").value).trim();
  if (!email) return toast("Écris d'abord ton email au-dessus.", true);
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) return toast(error.message, true);
  toast("Mail envoyé : ouvre le lien depuis ce téléphone.");
};

$("#form-nouveau-mdp").onsubmit = async (e) => {
  e.preventDefault();
  const password = String(new FormData(e.target).get("password"));
  const { error } = await sb.auth.updateUser({ password });
  if (error) {
    $("#erreur-mdp").textContent = error.message;
    $("#erreur-mdp").hidden = false;
    return;
  }
  history.replaceState(null, "", location.pathname);
  toast("Mot de passe changé ✅");
  const { data } = await sb.auth.getSession();
  if (data.session) entrer(data.session);
};

async function entrer(session) {
  etat.session = session;
  const email = session.user.email;
  const { data: m } = await sb.from("app_membres").select("prenom,notifs").ilike("email", email).maybeSingle();
  if (!m) {
    await sb.auth.signOut();
    montrer("ecran-connexion");
    $("#erreur-connexion").textContent = "Ce compte n'a pas accès à l'app.";
    $("#erreur-connexion").hidden = false;
    return;
  }
  etat.moi = { prenom: m.prenom, email, notifs: m.notifs ?? {} };
  $("#prenom").textContent = m.prenom;
  $("#initiale").textContent = (m.prenom || "?").charAt(0).toUpperCase();
  $("#form-nom [name=prenom]").value = m.prenom;
  $("#email-connecte").textContent = email;
  montrer("app");
  await chargerReferentiels();
  brancherTempsReel();
  aller(location.hash.length > 1 ? location.hash.slice(1).split("&")[0] : prefs.demarrage);
  toutRafraichir();
  majNotifs();
  setTimeout(proposerFaceId, 1200);
}

// ---------- Navigation ----------
const VUES = ["avis", "insta", "creer", "listes", "stats", "activite", "reglages"];
function aller(vue) {
  if (!VUES.includes(vue)) vue = "avis";
  if (vue === "activite" && etat.vue && etat.vue !== "activite") etat.vuePrecedente = etat.vue;
  etat.vue = vue;
  for (const v of $$(".vue")) v.hidden = v.dataset.vue !== vue;
  for (const b of $$("#barre button")) b.classList.toggle("actif", b.dataset.aller === vue);
  $("#cloche").classList.toggle("actif", vue === "activite");
  history.replaceState(history.state, "", "#" + vue);
  window.scrollTo({ top: 0 });
  if (vue === "activite") {
    etat.derniereVueActivite = Date.now();
    localStorage.setItem("meute:vu-activite", String(etat.derniereVueActivite));
    $("#badge-activite").hidden = true;
    chargerActivite();
  }
  if (vue === "stats") chargerStats();
  if (vue === "listes") chargerListes();
  if (vue === "reglages") {
    majFaceIdReglage();
    majNotifs();
    dessinerTypesNotifs();
  }
}
for (const b of $$("#barre button")) {
  b.onclick = () => {
    const cible = b.dataset.aller;
    // Toucher l'onglet où l'on est déjà = revenir à sa page principale
    if (cible === etat.vue) {
      if (cible === "creer" && outilActif) return fermerOutil();
      if (cible === "avis" && histoOuvert) return fermerHistorique();
      if (cible === "listes" && listesEtat.ouverte) return fermerListe();
      return window.scrollTo({ top: 0, behavior: "smooth" });
    }
    aller(cible);
  };
}
$("#cloche").onclick = () => aller(etat.vue === "activite" ? etat.vuePrecedente || "avis" : "activite");
$("#retour-activite").onclick = () => aller(etat.vuePrecedente || "avis");

// Sous-pages (historique, outils de Créer) : glisser depuis le bord gauche pour revenir
function glisserPourRevenir(el, fermer) {
  let x0 = null, y0 = 0;
  el.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    x0 = t.clientX < 28 ? t.clientX : null;
    y0 = t.clientY;
  }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const t = e.changedTouches[0];
    if (t.clientX - x0 > 70 && Math.abs(t.clientY - y0) < 60) fermer();
    x0 = null;
  }, { passive: true });
}
function animer(el, classe) {
  el.classList.remove("entre", "revient");
  void el.offsetWidth;
  el.classList.add(classe);
}
window.addEventListener("popstate", (e) => {
  if (histoOuvert && !e.state?.page) fermerHistorique(true);
  if (outilActif && !e.state?.outil) fermerOutil(true);
  if (listesEtat.ouverte && !e.state?.liste) fermerListe(true);
});

// ---------- Historique (sous-page de Avis) ----------
let histoOuvert = false;
function ouvrirHistorique() {
  histoOuvert = true;
  $("#avis-accueil").hidden = true;
  const page = $("#page-historique");
  page.hidden = false;
  animer(page, "entre");
  if (!history.state?.page) history.pushState({ page: "historique" }, "", location.hash);
  window.scrollTo({ top: 0 });
  chargerHistorique(true);
}
function fermerHistorique(depuisHistorique = false) {
  if (!histoOuvert) return;
  histoOuvert = false;
  $("#page-historique").hidden = true;
  const acc = $("#avis-accueil");
  acc.hidden = false;
  animer(acc, "revient");
  if (!depuisHistorique && history.state?.page) history.back();
  window.scrollTo({ top: 0 });
}
$("#ouvrir-historique").onclick = ouvrirHistorique;
$("#retour-historique").onclick = () => fermerHistorique();
glisserPourRevenir($("#page-historique"), () => fermerHistorique());

// ---------- Feuille de détail ----------
function ouvrirFeuille(html) {
  $("#feuille-contenu").innerHTML = html;
  $("#feuille").hidden = false;
  document.body.style.overflow = "hidden";
  $(".feuille-corps").scrollTop = 0;
  return $("#feuille-contenu");
}
function fermerFeuille() {
  $("#feuille").hidden = true;
  document.body.style.overflow = "";
  etat.feuille = null;
}
for (const el of $$("[data-fermer]")) el.onclick = fermerFeuille;

// ---------- Données de base ----------
async function chargerReferentiels() {
  const [{ data: comptes }, { data: lieux }] = await Promise.all([
    sb.from("insta_comptes").select("slug,nom,ig_username,actif").eq("actif", true).order("slug"),
    sb.from("insta_lieux").select("compte_slug,ville"),
  ]);
  etat.comptes = comptes ?? [];
  etat.lieux = lieux ?? [];
  etat.compteChoisi ??= (etat.comptes.find((c) => c.slug === "chien-fou") ?? etat.comptes[0])?.slug ?? null;
  etat.compteStats ??= (etat.comptes.find((c) => c.slug === "chien-fou" && c.ig_username) ?? etat.comptes.find((c) => c.ig_username) ?? etat.comptes[0])?.slug ?? null;
  dessinerPucesComptes();
}

const PASTILLE = { get "chien-fou"() { return document.documentElement.dataset.theme === "sombre" ? "⚪" : "⚫"; }, "chien-jaune": "🟡", "chat-vert": "🟢", barback: "🔴" };
const nomCourt = (slug) => (etat.comptes.find((c) => c.slug === slug)?.nom ?? slug ?? "").replace(/^Le /, "");

function dessinerPucesComptes() {
  const rendu = (sel, cle, apres) => {
    const zone = $(sel);
    zone.innerHTML = etat.comptes.map((c) =>
      `<button class="puce${etat[cle] === c.slug ? " actif" : ""}" data-slug="${esc(c.slug)}">${PASTILLE[c.slug] ?? "•"} ${esc(c.nom.replace(/^Le /, ""))}</button>`
    ).join("");
    for (const b of $$("button", zone)) {
      b.onclick = () => {
        etat[cle] = b.dataset.slug;
        $$("button", zone).forEach((x) => x.classList.toggle("actif", x === b));
        apres?.();
      };
    }
  };
  rendu("#choix-compte-stats", "compteStats", () => {
    afficherChiffres();
    afficherAvisStats();
    afficherRecap();
  });
}

function toutRafraichir() {
  chargerAvis();
  chargerCommentaires();
  chargerRappels();
  chargerActivite(true);
  chargerListes();
}

// ---------- Temps réel ----------
let canal = null;
function brancherTempsReel() {
  if (canal) sb.removeChannel(canal);
  const plus_tard = {};
  const bientot = (cle, fn) => {
    clearTimeout(plus_tard[cle]);
    plus_tard[cle] = setTimeout(fn, 250);
  };
  canal = sb.channel("meute")
    .on("postgres_changes", { event: "*", schema: "public", table: "avis_negatifs" }, (p) => {
      bientot("avis", chargerAvis);
      if (histoOuvert) bientot("histo", () => chargerHistorique(true));
      // L'avis ouvert vient d'être traité par quelqu'un d'autre
      const n = p.new;
      if (etat.feuille?.type === "avis" && n?.review_id === etat.feuille.id && n.status !== "pending" && n.status !== "en_cours" && !etat.feuille.parMoi) {
        fermerFeuille();
        toast(n.traite_par ? `${n.traite_par} vient de s'en occuper ✅` : "Cet avis vient d'être traité ✅");
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "app_avis_auto" }, () => {
      if (histoOuvert) bientot("histo", () => chargerHistorique(true));
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "insta_commentaires" }, (p) => {
      bientot("com", chargerCommentaires);
      const n = p.new;
      if (etat.feuille?.type === "com" && n?.comment_id === etat.feuille.id && n.statut !== "alerte" && !etat.feuille.parMoi) {
        fermerFeuille();
        toast("Ce commentaire vient d'être traité ✅");
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "app_listes" }, () => bientot("listes", chargerListes))
    .on("postgres_changes", { event: "*", schema: "public", table: "app_taches" }, () => bientot("listes", chargerListes))
    .on("postgres_changes", { event: "*", schema: "public", table: "insta_rappels" }, () => bientot("rappels", chargerRappels))
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "app_fil" }, () => bientot("fil", () => chargerActivite(etat.vue !== "activite")))
    .subscribe((statut) => {
      $("#sync").className = "pastille-sync " + (statut === "SUBSCRIBED" ? "ok" : statut === "CHANNEL_ERROR" || statut === "TIMED_OUT" ? "ko" : "");
    });
}

// Retour dans l'app : on remet tout à jour (iOS coupe la connexion en arrière-plan)
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") faceId.cacheLe = Date.now();
  if (document.visibilityState === "visible" && etat.session && faceId.cacheLe && Date.now() - faceId.cacheLe > 5 * 60_000) verrouiller();
  if (document.visibilityState === "visible") navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
  if (document.visibilityState === "visible" && etat.session) {
    toutRafraichir();
    if (canal?.state !== "joined") brancherTempsReel();
  }
});

function majBadges() {
  const nbAvis = etat.avis.length;
  const nbCom = etat.commentaires.length;
  $("#sous-avis").textContent = nbAvis ? `${nbAvis} à traiter` : "Tout est à jour";
  $("#cpt-com").textContent = nbCom || "";
  $("#badge-avis").textContent = nbAvis;
  $("#badge-avis").hidden = !nbAvis;
  $("#badge-insta").textContent = nbCom;
  $("#badge-insta").hidden = !nbCom;
  const total = nbAvis + nbCom;
  if (navigator.setAppBadge) (total ? navigator.setAppBadge(total) : navigator.clearAppBadge()).catch(() => {});
}

// =====================================================================
// AVIS
// =====================================================================
async function chargerAvis() {
  const { data, error } = await sb.from("avis_negatifs").select("*").in("status", ["pending", "en_cours"]).order("created", { ascending: false });
  if (error) return;
  etat.avis = data ?? [];
  majBadges();
  const zone = $("#liste-avis");
  if (!etat.avis.length) {
    zone.innerHTML = vide("Aucun avis à traiter. Tout est à jour 👌");
    return;
  }
  zone.innerHTML = etat.avis.map((a) => `
    <button class="carte" data-avis="${esc(a.review_id)}">
      <div class="avis-tete"><span class="resto">${esc(a.restaurant)}${a.origine !== "negatif" ? `<span class="etiquette">à vérifier</span>` : ""}${a.status === "en_cours" ? `<span class="etiquette chaude">en cours</span>` : ""}</span><span class="etoiles">${etoiles(a.stars)}</span></div>
      <div class="meta">${esc(a.author ?? "")} · ${dateCourte(a.created)}</div>
      <p class="resume">${esc(a.summary ?? (a.comment ? a.comment.slice(0, 90) : "Note sans commentaire"))}</p>
    </button>`).join("");
  for (const b of $$("[data-avis]", zone)) b.onclick = () => ouvrirAvis(b.dataset.avis);
}

async function ouvrirAvis(id) {
  let a = etat.avis.find((x) => x.review_id === id);
  if (!a) return;
  etat.feuille = { type: "avis", id };
  const original = a.comment || "";
  const traduit = a.avis_fr && a.avis_fr !== "-" ? a.avis_fr : "";
  const c = ouvrirFeuille(`
    <h2>${esc(a.restaurant)}</h2>
    <div class="meta"><span class="etoiles">${etoiles(a.stars)}</span> · ${esc(a.author ?? "")} · ${dateCourte(a.created)}</div>
    <div class="titre-section">L'avis</div>
    <div class="bloc-texte" id="txt-avis">${esc(traduit || original || "(note sans commentaire)")}</div>
    ${traduit ? `<button class="lien" id="voir-original" style="margin:-4px 0 0">Voir l'avis original</button>` : ""}
    <div class="titre-section">Réponse</div>
    <div id="zone-reponse">${a.draft ? "" : attente("Je prépare une proposition…")}</div>
    <textarea id="reponse" rows="5" ${a.draft ? "" : "hidden"}>${esc(a.draft ?? "")}</textarea>
    <p class="trad" id="trad"></p>
    <div class="actions">
      <button class="bouton plein-large" id="publier">Publier sur Google</button>
      <div class="rangee">
        <button class="bouton discret" id="autre">🔄 Autre version</button>
        <button class="bouton discret" id="reformuler">✍️ Reformuler</button>
      </div>
      <div class="rangee">
        <button class="bouton discret" id="deja-repondu">✓ Déjà répondu sur Google</button>
        <button class="bouton discret" id="ignorer">Ne pas répondre</button>
        ${a.reply_url ? `<a class="bouton discret" href="${esc(a.reply_url)}" target="_blank" rel="noopener">Ouvrir sur Google</a>` : ""}
      </div>
    </div>`);
  const ta = $("#reponse", c);
  const majTrad = (fr) => ($("#trad", c).textContent = fr && fr !== "-" ? `🇫🇷 ${fr}` : "");
  majTrad(a.draft_fr);
  ta.oninput = () => majTrad("");
  if (traduit) {
    let orig = false;
    $("#voir-original", c).onclick = (e) => {
      orig = !orig;
      $("#txt-avis", c).textContent = orig ? original : traduit;
      e.target.textContent = orig ? "Voir la traduction" : "Voir l'avis original";
    };
  }
  const proposer = async (nouvelle) => {
    try {
      const r = await avisApi("brouillon", { review_id: id, nouvelle });
      ta.value = r.draft ?? "";
      ta.hidden = false;
      $("#zone-reponse", c).innerHTML = "";
      majTrad(r.draft_fr);
      if (r.avis_fr && r.avis_fr !== "-" && !traduit) $("#txt-avis", c).textContent = r.avis_fr;
    } catch (e) {
      $("#zone-reponse", c).innerHTML = `<p class="erreur">${esc(e.message)}</p>`;
      ta.hidden = false;
    }
  };
  if (!a.draft) proposer(false);
  $("#autre", c).onclick = (e) => occupe(e.currentTarget, () => proposer(true));
  $("#reformuler", c).onclick = (e) => occupe(e.currentTarget, async () => {
    if (!ta.value.trim()) return toast("Écris ta réponse dans la case, je la reformule.", true);
    try {
      const r = await avisApi("reformuler", { review_id: id, texte: ta.value });
      ta.value = r.draft;
      majTrad(r.draft_fr);
    } catch (x) {
      toast(x.message, true);
    }
  });
  $("#publier", c).onclick = (e) => occupe(e.currentTarget, async () => {
    if (!ta.value.trim()) return toast("La réponse est vide.", true);
    etat.feuille.parMoi = true;
    try {
      await avisApi("publier", { review_id: id, texte: ta.value });
      fermerFeuille();
      toast("Réponse envoyée ✅ Elle sera sur Google d'ici quelques minutes.");
    } catch (x) {
      etat.feuille && (etat.feuille.parMoi = false);
      toast(x.message, true);
    }
  });
  $("#deja-repondu", c).onclick = (e) => occupe(e.currentTarget, async () => {
    etat.feuille.parMoi = true;
    const { error } = await sb.rpc("avis_marquer_repondu", { p_review_id: id });
    if (error) {
      etat.feuille.parMoi = false;
      return toast(error.message, true);
    }
    fermerFeuille();
    toast("Noté ✅ La réponse Google apparaîtra dans l'historique.");
  });
  $("#ignorer", c).onclick = (e) => occupe(e.currentTarget, async () => {
    if (!confirm("On ne répond pas du tout à cet avis ?")) return;
    etat.feuille.parMoi = true;
    try {
      await avisApi("ignorer", { review_id: id });
      fermerFeuille();
      toast("Ok, l'avis sort de la liste.");
    } catch (x) {
      toast(x.message, true);
    }
  });
}

// ---------- Historique ----------
const PAGE = 40;
for (const b of $$("#filtre-type button")) {
  b.onclick = () => {
    $$("#filtre-type button").forEach((x) => x.classList.toggle("actif", x === b));
    etat.histo.type = b.dataset.v;
    chargerHistorique(true);
  };
}
$("#filtre-resto").onchange = (e) => {
  etat.histo.resto = e.target.value;
  chargerHistorique(true);
};
$("#plus-historique").onclick = () => chargerHistorique(false);

let restosConnus = false;
async function remplirRestos() {
  if (restosConnus) return;
  const [{ data: a }, { data: b }] = await Promise.all([
    sb.from("app_avis_auto").select("restaurant").limit(1000),
    sb.from("avis_negatifs").select("restaurant").limit(1000),
  ]);
  const noms = [...new Set([...(a ?? []), ...(b ?? [])].map((x) => x.restaurant).filter(Boolean))].sort();
  $("#filtre-resto").innerHTML = `<option value="">Tous les restos</option>` + noms.map((r) => `<option>${esc(r)}</option>`).join("");
  restosConnus = true;
}

let histoItems = [];
async function chargerHistorique(reset) {
  remplirRestos();
  if (reset) {
    etat.histo.page = 0;
    histoItems = [];
    $("#liste-historique").innerHTML = attente("Chargement…");
  }
  const { type, resto, page } = etat.histo;
  const de = page * PAGE, a = de + PAGE - 1;
  const req = [];
  if (type !== "main") {
    let q = sb.from("app_avis_auto").select("*").order("publie_le", { ascending: false }).range(de, a);
    if (resto) q = q.eq("restaurant", resto);
    req.push(q.then(({ data }) => (data ?? []).map((x) => ({ ...x, quand: x.publie_le, genre: "auto" }))));
  }
  if (type !== "auto") {
    let q = sb.from("avis_negatifs").select("*").in("status", ["done", "skipped"]).order("traite_le", { ascending: false, nullsFirst: false }).order("updated_at", { ascending: false }).range(de, a);
    if (resto) q = q.eq("restaurant", resto);
    req.push(q.then(({ data }) => (data ?? []).map((x) => ({ ...x, quand: x.traite_le ?? x.updated_at, genre: "main" }))));
  }
  const lots = await Promise.all(req);
  const nouveaux = lots.flat();
  histoItems = [...histoItems, ...nouveaux].sort((x, y) => new Date(y.quand) - new Date(x.quand));
  etat.histo.page++;
  $("#plus-historique").hidden = !lots.some((l) => l.length === PAGE);
  const zone = $("#liste-historique");
  if (!histoItems.length) {
    zone.innerHTML = vide("Rien pour l'instant. Les réponses apparaîtront ici.");
    return;
  }
  zone.innerHTML = histoItems.map((h) => {
    const rep = h.genre === "auto" ? h.reponse : (h.reponse_publiee ?? (h.status === "done" ? h.draft : null));
    const qui = h.genre === "auto" ? "Réponse auto" : h.status === "skipped" ? `Ignoré${h.traite_par ? ` par ${h.traite_par}` : ""}` : `Répondu${h.traite_par && h.traite_par !== "Google" ? ` par ${h.traite_par}` : " sur Google"}`;
    return `<div class="carte${h.reply_url ? " cliquable" : ""}"${h.reply_url ? ` data-lien="${esc(h.reply_url)}"` : ""}>
      <div class="avis-tete"><span class="resto">${esc(h.restaurant)}</span><span class="etoiles">${etoiles(h.stars)}</span></div>
      <div class="meta">${esc(h.author ?? "")} · avis du ${dateCourte(h.created)}</div>
      ${h.comment ? `<p class="repli">${esc(h.comment)}</p>` : ""}
      <div class="reponse"><span class="meta">${esc(qui)} · ${dateCourte(h.quand)}</span>${rep ? esc(rep) : "<i>—</i>"}</div>
      ${h.reply_url ? `<div class="lien-avis">Voir l'avis sur Google ↗</div>` : ""}
    </div>`;
  }).join("");
  for (const c of $$("[data-lien]", zone)) {
    c.onclick = (e) => {
      // Toucher le texte de l'avis le déplie ; ailleurs, on ouvre l'avis sur Google
      const repli = e.target.closest(".repli");
      if (repli && !repli.classList.contains("ouvert")) return repli.classList.add("ouvert");
      window.open(c.dataset.lien, "_blank", "noopener");
    };
  }
  for (const r of $$(".carte:not([data-lien]) .repli", zone)) r.onclick = () => r.classList.toggle("ouvert");
}

// =====================================================================
// INSTA
// =====================================================================
const COCHE = `<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const FORMATS = { REEL: "Réel", POST: "Post", STORY: "Story" };
const jourParis = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

let listePreparee = false;
async function chargerRappels() {
  const jour = jourParis();
  const date = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
  $("#date-jour").textContent = date.charAt(0).toUpperCase() + date.slice(1);
  const { data } = await sb.from("insta_rappels").select("*").eq("jour", jour).order("ordre");
  const zone = $("#liste-rappels");
  $("#progres-jour").textContent = data?.length ? `${data.filter((l) => l.fait).length}/${data.length}` : "";
  if (!data?.length) {
    // La liste se crée d'après le planning édito : on la demande si le bot ne l'a pas encore faite
    if (!listePreparee) {
      listePreparee = true;
      zone.innerHTML = attente("Je prépare la liste du jour…");
      instaApi("rappels_preparer", {}).catch(() => {});
      setTimeout(() => chargerRappels(), 12_000);
      return;
    }
    zone.innerHTML = vide("Rien à poster aujourd'hui d'après le planning édito.");
    return;
  }
  zone.innerHTML = data.map((l) => `
    <div class="carte rappel${l.fait ? " fait" : ""}">
      <button class="case${l.fait ? " coche" : ""}" data-ordre="${l.ordre}" aria-label="Cocher">${l.fait ? COCHE : ""}</button>
      <div class="detail"><div class="resto">${PASTILLE[l.compte_slug] ?? "•"} ${esc(nomCourt(l.compte_slug))} · ${FORMATS[l.format] ?? esc(l.format)}</div>
      <div class="meta">${l.fait ? esc(l.detail ?? (l.par ? `fait par ${l.par}` : "fait")) : "à faire"}</div></div>
    </div>`).join("");
  for (const b of $$(".case", zone)) {
    b.onclick = async () => {
      b.classList.toggle("coche");
      b.innerHTML = b.classList.contains("coche") ? COCHE : "";
      try {
        await instaApi("rappel", { jour, ordre: Number(b.dataset.ordre) });
      } catch (e) {
        toast(e.message, true);
        chargerRappels();
      }
    };
  }
}

// ---------- Commentaires ----------
async function chargerCommentaires() {
  const { data } = await sb.from("insta_commentaires").select("*").eq("statut", "alerte").order("commented_at", { ascending: false });
  etat.commentaires = data ?? [];
  majBadges();
  const zone = $("#liste-com");
  if (!etat.commentaires.length) {
    zone.innerHTML = vide("Aucun commentaire sans réponse 👌");
    return;
  }
  zone.innerHTML = etat.commentaires.map((c) => `
    <button class="carte" data-com="${esc(c.comment_id)}">
      <div class="avis-tete"><span class="resto">${PASTILLE[c.compte_slug] ?? "•"} ${esc(nomCourt(c.compte_slug))}</span><span class="meta">${dateCourte(c.commented_at)}</span></div>
      <div class="meta">@${esc(c.username ?? "?")}</div>
      <p class="resume">« ${esc(c.texte ?? "")} »</p>
    </button>`).join("");
  for (const b of $$("[data-com]", zone)) b.onclick = () => ouvrirCommentaire(b.dataset.com);
}

$("#verif-insta").onclick = (e) => occupe(e.currentTarget, async () => {
  try {
    await instaApi("rappels_verifier", {});
    toast("Je regarde sur Insta, ça se coche tout seul d'ici 30 secondes.");
  } catch (x) {
    toast(x.message, true);
  }
});

$("#scan-com").onclick = (e) => occupe(e.currentTarget, async () => {
  try {
    await instaApi("commentaires_scan", {});
    toast("C'est lancé : les nouveaux commentaires arrivent d'ici une minute.");
  } catch (x) {
    toast(x.message, true);
  }
});

function ouvrirCommentaire(id) {
  const cm = etat.commentaires.find((x) => x.comment_id === id);
  if (!cm) return;
  etat.feuille = { type: "com", id };
  const c = ouvrirFeuille(`
    <h2>${esc(nomCourt(cm.compte_slug))}</h2>
    <div class="meta">@${esc(cm.username ?? "?")} · ${dateCourte(cm.commented_at)} · <a href="${esc(cm.permalink ?? "#")}" target="_blank" rel="noopener">voir la publication</a></div>
    <div class="bloc-texte">${esc(cm.texte ?? "")}</div>
    <div class="titre-section">Réponse</div>
    <div id="zone-rep">${attente("J'écris une proposition…")}</div>
    <textarea id="rep" rows="3" hidden></textarea>
    <div class="actions">
      <button class="bouton plein-large" id="publier">Publier sur Insta</button>
      <div class="rangee">
        <button class="bouton discret" id="autre">🔄 Autre version</button>
        <button class="bouton discret" id="ignorer">🙈 Ignorer</button>
      </div>
    </div>`);
  const ta = $("#rep", c);
  const proposer = async (precedent) => {
    try {
      const r = await instaApi("reponse_proposer", { comment_id: id, precedent });
      ta.value = r.texte;
      ta.hidden = false;
      $("#zone-rep", c).innerHTML = "";
    } catch (e) {
      $("#zone-rep", c).innerHTML = `<p class="erreur">${esc(e.message)}</p>`;
      ta.hidden = false;
    }
  };
  proposer();
  $("#autre", c).onclick = (e) => occupe(e.currentTarget, () => proposer(ta.value || undefined));
  $("#publier", c).onclick = (e) => occupe(e.currentTarget, async () => {
    etat.feuille.parMoi = true;
    try {
      await instaApi("reponse_publier", { comment_id: id, texte: ta.value });
      fermerFeuille();
      toast("Réponse publiée sur Insta ✅");
    } catch (x) {
      etat.feuille && (etat.feuille.parMoi = false);
      toast(x.message, true);
    }
  });
  $("#ignorer", c).onclick = (e) => occupe(e.currentTarget, async () => {
    etat.feuille.parMoi = true;
    await instaApi("commentaire_ignorer", { comment_id: id }).catch((x) => toast(x.message, true));
    fermerFeuille();
  });
}

// ---------- Créer : chaque outil s'ouvre en page ----------
const OUTILS = {
  legende: { emoji: "✍️", titre: "Légende", sous: "Ajoute la photo ou la vidéo, j'écris la légende au ton du compte." },
  reel: { emoji: "🎬", titre: "Réels qui marchent", sous: "Ce qui a cartonné ces 30 derniers jours chez des restos du même style, et comment le refaire chez nous." },
  post: { emoji: "🖼", titre: "Posts qui marchent", sous: "Les photos et carrousels qui ont fait le plein ce mois-ci, et comment le refaire chez nous." },
  story: { emoji: "📱", titre: "Stories", sous: "Une séquence de stories qui s'enchaînent, prête à filmer." },
  planning: { emoji: "📅", titre: "Planning de la semaine", sous: "Une idée pour chaque créneau du planning édito, tous les comptes." },
};
const CHEVRON_G = `<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
let outilActif = null;
const resultats = {}; // "reel:chien-fou" → { promesse, fini, valeur, erreur, vu }

for (const b of $$("[data-outil]")) b.onclick = () => ouvrirOutil(b.dataset.outil);

function ouvrirOutil(outil) {
  outilActif = outil;
  $("#vue-creer").classList.add("en-outil");
  $("#creer-accueil").hidden = true;
  const page = $("#page-outil");
  page.hidden = false;
  animer(page, "entre");
  if (!history.state?.outil) history.pushState({ outil }, "", location.hash);
  window.scrollTo({ top: 0 });
  rendreOutil();
}

function fermerOutil(depuisHistorique = false) {
  if (!outilActif) return;
  outilActif = null;
  $("#vue-creer").classList.remove("en-outil");
  $("#page-outil").hidden = true;
  $("#page-outil").innerHTML = "";
  const acc = $("#creer-accueil");
  acc.hidden = false;
  animer(acc, "revient");
  majEtatsOutils();
  if (!depuisHistorique && history.state?.outil) history.back();
  window.scrollTo({ top: 0 });
}

glisserPourRevenir($("#page-outil"), () => fermerOutil());

const compteCourant = () => etat.comptes.find((x) => x.slug === etat.compteChoisi) ?? etat.comptes[0];
const RENDUS = { legende: pageLegende, reel: pageInspi, post: pageInspi, story: pageStories, planning: pagePlanning };

function rendreOutil() {
  const o = OUTILS[outilActif];
  const page = $("#page-outil");
  page.innerHTML = `
    <div class="retour-barre"><button class="retour" id="retour">${CHEVRON_G}Créer</button></div>
    <header class="page-tete">
      <h2><span class="page-icone">${o.emoji}</span>${esc(o.titre)}</h2>
      <p class="sous">${esc(o.sous)}</p>
    </header>
    ${outilActif === "planning" ? "" : `<div class="puces defile" id="page-comptes"></div>`}
    <div id="page-corps"></div>`;
  $("#retour").onclick = () => fermerOutil();
  if (outilActif !== "planning") {
    const zone = $("#page-comptes");
    zone.innerHTML = etat.comptes.map((c) =>
      `<button class="puce${c.slug === compteCourant()?.slug ? " actif" : ""}" data-slug="${esc(c.slug)}">${PASTILLE[c.slug] ?? "•"} ${esc(c.nom.replace(/^Le /, ""))}</button>`).join("");
    for (const b of $$("button", zone)) {
      b.onclick = () => {
        if (etat.compteChoisi === b.dataset.slug) return;
        etat.compteChoisi = b.dataset.slug;
        $$("button", zone).forEach((x) => x.classList.toggle("actif", x === b));
        RENDUS[outilActif]($("#page-corps"));
      };
    }
  }
  $(".puce.actif", $("#page-outil"))?.scrollIntoView({ inline: "center", block: "nearest" });
  RENDUS[outilActif]($("#page-corps"));
}

/** Lance une demande longue ; le résultat est gardé même si on quitte la page. */
function lancer(cle, fn) {
  const r = (resultats[cle] = { fini: false, vu: false });
  r.promesse = fn()
    .then((v) => (r.valeur = v), (e) => (r.erreur = e.message))
    .finally(() => {
      r.fini = true;
      const outil = cle.split(":")[0];
      if (outilActif !== outil && !r.erreur) toast(`${OUTILS[outil].emoji} ${OUTILS[outil].titre} : c'est prêt`);
      majEtatsOutils();
    });
  majEtatsOutils();
  return r;
}

/** Affiche l'état d'une demande dans une zone, et se met à jour quand elle se termine. */
function suivre(cle, zone, rendu, chargement, refaire) {
  const r = resultats[cle];
  zone.dataset.cle = cle;
  if (!r) return;
  if (!r.fini) {
    zone.innerHTML = chargement;
    r.promesse.then(() => zone.isConnected && zone.dataset.cle === cle && suivre(cle, zone, rendu, chargement, refaire));
    return;
  }
  r.vu = true;
  majEtatsOutils();
  if (r.erreur) {
    zone.innerHTML = `<div class="bloc-erreur"><p>${esc(r.erreur)}</p><button class="bouton discret petit">Réessayer</button></div>`;
    $("button", zone).onclick = refaire;
  } else rendu(r.valeur);
}

/** Petit indicateur sur l'accueil de Créer : en cours / prêt. */
function majEtatsOutils() {
  for (const el of $$("[data-etat]")) {
    const rs = Object.entries(resultats).filter(([k]) => k.split(":")[0] === el.dataset.etat).map(([, v]) => v);
    if (rs.some((r) => !r.fini)) el.innerHTML = `<span class="roue"></span>`;
    else if (rs.some((r) => r.fini && !r.vu && !r.erreur)) el.innerHTML = `<span class="pret">Prêt</span>`;
    else el.innerHTML = "";
  }
  $("#badge-creer").hidden = !Object.values(resultats).some((r) => r.fini && !r.vu && !r.erreur);
}

function chargementCartes(texte, n = 3) {
  return `<div class="attente-texte"><span class="roue"></span>${esc(texte)}</div>` +
    Array.from({ length: n }, () => `<div class="squelette"><i></i><div><b></b><b></b><b class="court"></b></div></div>`).join("");
}

async function copier(texte, message = "Copié ✅") {
  try {
    await navigator.clipboard.writeText(texte);
    toast(message);
    return true;
  } catch {
    toast("Impossible de copier : sélectionne le texte à la main.", true);
    return false;
  }
}

// ---------- Réels / posts qui marchent ----------
function pageInspi(corps) {
  const c = compteCourant();
  const format = outilActif;
  const cle = `${format}:${c.slug}`;
  corps.innerHTML = `<div id="inspi-res"></div>`;
  const zone = $("#inspi-res", corps);
  const go = () => {
    lancer(cle, () => instaApi("idees", { type: format, slug: c.slug }));
    afficher();
  };
  const afficher = () => suivre(cle, zone, (r) => rendreInspi(zone, r, format, go),
    chargementCartes(`Je fouille chez une quinzaine de restos du même style… 1 à 2 min. Tu peux aller ailleurs, je garde le résultat.`), go);
  if (!resultats[cle]) go();
  else afficher();
}

function rendreInspi(zone, r, format, refaire) {
  const items = r.items ?? [];
  const notes = (r.notes ?? []).map((n) => `<p class="inspi-note">${esc(n)}</p>`).join("");
  if (!items.length) {
    zone.innerHTML = notes + vide("Rien de marquant trouvé pour le moment.") + `<button class="bouton discret plein-large" id="inspi-autre">🔄 Réessayer</button>`;
    $("#inspi-autre", zone).onclick = refaire;
    return;
  }
  zone.innerHTML = notes + items.map((x, i) => carteInspi(x, i, format)).join("") +
    `<button class="bouton discret plein-large" id="inspi-autre">🔄 Piocher d'autres restos</button>`;
  $("#inspi-autre", zone).onclick = refaire;
  for (const img of $$("img", zone)) img.onerror = () => img.remove();
  for (const b of $$("[data-copier]", zone)) b.onclick = () => copier(items[Number(b.dataset.copier)].idee, "Idée copiée ✅");
  const slugInspi = zone.dataset.cle?.split(":")[1] ?? compteCourant()?.slug;
  for (const b of $$("[data-garder]", zone)) {
    b.onclick = () => {
      const x = items[Number(b.dataset.garder)];
      garderIdee(slugInspi, `${format === "reel" ? "Réel" : "Post"} : ${x.idee} (inspi @${x.compte})`, x.url, b);
    };
  }
  for (const p of $$(".inspi-legende", zone)) p.onclick = () => p.classList.toggle("ouvert");
}

function carteInspi(x, i, format) {
  const perf = x.perf ? x.perf.replace(/\s*leur habitude.*/, "") : null;
  const url = esc(x.url);
  return `<article class="inspi">
    <div class="inspi-haut">
      <a class="inspi-media ${format}" href="${url}" target="_blank" rel="noopener">
        <span class="inspi-fond">${esc((x.compte[0] ?? "?").toUpperCase())}</span>
        ${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
        <span class="inspi-rang">${i + 1}</span>
        ${format === "reel" ? `<span class="inspi-lecture"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg></span>` : ""}
      </a>
      <div class="inspi-infos">
        <div class="inspi-compte">
          ${x.avatar ? `<img class="avatar" src="${esc(x.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc((x.compte[0] ?? "?").toUpperCase())}</span>`}
          <span>@${esc(x.compte)}</span>${x.favori ? `<span class="badge-favori">⭐ favori</span>` : ""}
        </div>
        <div class="inspi-mesure">${esc(x.mesure ?? "")}</div>
        ${perf ? `<div class="inspi-perf"><b>${esc(perf)}</b> leur moyenne</div>` : ""}
        ${x.depuis ? `<div class="meta">${esc(x.depuis)}</div>` : ""}
        ${x.legende ? `<p class="inspi-legende">« ${esc(x.legende)} »</p>` : ""}
      </div>
    </div>
    ${x.pourquoi ? `<div class="inspi-pourquoi"><span class="inspi-label">Pourquoi ça marche</span>${esc(x.pourquoi)}</div>` : ""}
    ${x.idee ? `<div class="inspi-idee"><span class="inspi-label">💡 À refaire chez nous</span><p>${esc(x.idee)}</p>
      <div class="inspi-idee-actions"><button class="mini-garder" data-copier="${i}">Copier</button><button class="mini-garder" data-garder="${i}">⭐ Garder</button></div></div>` : ""}
    <a class="bouton discret petit plein-large inspi-voir" href="${url}" target="_blank" rel="noopener">Voir sur Insta ↗</a>
  </article>`;
}

// ---------- Stories ----------
const themesStory = {};
function pageStories(corps) {
  const c = compteCourant();
  const cle = `story:${c.slug}`;
  corps.innerHTML = `
    <div class="carte formulaire">
      <div class="champ-label">Un thème ? <span>facultatif</span></div>
      <input id="theme" placeholder="Noël, brunch, nouvelle carte…" value="${esc(themesStory[c.slug] ?? "")}">
      <div class="puces petites" id="themes">${["Coulisses", "Week-end", "Nouveauté", "L'équipe", "La saison"].map((t) => `<button class="puce">${esc(t)}</button>`).join("")}</div>
      <button class="bouton plein-large" id="story-go">${resultats[cle] ? "🔄 Une autre séquence" : "Proposer une séquence"}</button>
    </div>
    <div id="story-res"></div>`;
  const zone = $("#story-res", corps);
  const champ = $("#theme", corps);
  for (const b of $$("#themes .puce", corps)) b.onclick = () => (champ.value = b.textContent);
  const go = () => {
    themesStory[c.slug] = champ.value.trim();
    lancer(cle, () => instaApi("idees", { type: "story", slug: c.slug, sujet: champ.value.trim() }));
    $("#story-go", corps).textContent = "🔄 Une autre séquence";
    afficher();
  };
  const afficher = () => suivre(cle, zone, (r) => rendreStories(zone, r), `<div class="attente-texte"><span class="roue"></span>J'écris la séquence… (jusqu'à 1 min)</div>`, go);
  $("#story-go", corps).onclick = go;
  if (resultats[cle]) afficher();
}

function rendreStories(zone, r) {
  const st = r.stories ?? [];
  zone.innerHTML = `
    <div class="story-tete"><h3>${esc(r.titre ?? "Séquence")}</h3><span class="meta">${st.length} stories${st.length > 1 ? " · glisse →" : ""}</span></div>
    <div class="storyboard">${st.map((s, i) => `
      <div class="story">
        <div class="story-barres">${st.map((_, j) => `<i class="${j <= i ? "plein" : ""}"></i>`).join("")}</div>
        <div class="story-num">${i + 1}/${st.length}</div>
        <div class="story-ecran">
          <p class="story-texte">${esc(s.texte)}</p>
          ${s.sticker ? `<span class="story-sticker">${esc(s.sticker)}</span>` : ""}
        </div>
        <div class="story-filmer"><span>🎥 À filmer</span>${esc(s.visuel)}</div>
      </div>`).join("")}
    </div>
    <div class="rangee deux"><button class="bouton discret petit" id="story-copier">📋 Copier</button><button class="bouton discret petit" id="story-garder">⭐ Garder</button></div>`;
  $("#story-garder", zone).onclick = (e) => garderIdee(compteCourant().slug,
    `Stories « ${r.titre} » : ` + st.map((s, i) => `${i + 1}) ${s.visuel}`).join(" · "), null, e.currentTarget);
  $("#story-copier", zone).onclick = () => copier(
    `${r.titre}\n\n` + st.map((s, i) => `${i + 1}. ${s.visuel}\nTexte : ${s.texte}${s.sticker ? `\nSticker : ${s.sticker}` : ""}`).join("\n\n"),
    "Séquence copiée ✅",
  );
}

// ---------- Planning ----------
let offsetPlanning = 0;
function pagePlanning(corps) {
  corps.innerHTML = `
    <div class="onglets-mini" id="pl-semaine">
      <button data-o="0" class="${offsetPlanning === 0 ? "actif" : ""}">Cette semaine</button>
      <button data-o="1" class="${offsetPlanning === 1 ? "actif" : ""}">Semaine prochaine</button>
    </div>
    <div id="pl-res"></div>`;
  for (const b of $$("#pl-semaine button", corps)) {
    b.onclick = () => {
      offsetPlanning = Number(b.dataset.o);
      $$("#pl-semaine button", corps).forEach((x) => x.classList.toggle("actif", x === b));
      planningSemaineUI($("#pl-res", corps));
    };
  }
  planningSemaineUI($("#pl-res", corps));
}

function planningSemaineUI(zone) {
  const offset = offsetPlanning;
  const cle = `planning:${offset}`;
  const go = (inverser = false) => {
    lancer(cle, () => instaApi("planning", { offset, inverser }));
    afficher();
  };
  const afficher = () => suivre(cle, zone, (r) => rendrePlanning(zone, r, go),
    chargementCartes("Je prépare une idée par créneau… (jusqu'à 1 min)", 4), () => go());
  if (resultats[cle]) return afficher();
  zone.dataset.cle = cle;
  zone.innerHTML = `<div class="carte appel">
    <p>${offset === 0 ? "Les idées pour les créneaux de cette semaine" : "Les idées pour les créneaux de la semaine prochaine"}, compte par compte.</p>
    <button class="bouton plein-large" id="pl-go">Proposer les idées</button></div>`;
  $("#pl-go", zone).onclick = () => go();
}

function rendrePlanning(zone, r, go) {
  const jourFr = (iso, opts) => new Date(iso + "T12:00:00Z").toLocaleDateString("fr-FR", { timeZone: "UTC", ...opts });
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  zone.innerHTML = `
    <div class="pl-tete">
      <div><h3>Du ${jourFr(r.debut, { day: "numeric", month: "short" })} au ${jourFr(r.fin, { day: "numeric", month: "short" })}</h3>
      <span class="meta">${PASTILLE["chien-fou"]} Chien Fou : ${esc(r.chienFou)}</span></div>
      <button class="bouton discret petit" id="pl-inv">🔁 Inverser</button>
    </div>
    ${(r.jours ?? []).map((j) => `
      <section class="pl-jour${j.date === aujourdhui ? " aujourdhui" : ""}">
        <h4>${esc(j.jour)} <span>${jourFr(j.date, { day: "numeric", month: "long" })}</span>${j.date === aujourdhui ? `<em>Aujourd'hui</em>` : ""}</h4>
        ${j.creneaux.map((cr) => `
          <div class="pl-creneau" style="--c:${couleur(cr.slug)}">
            <div class="pl-ligne">
              <span class="resto">${PASTILLE[cr.slug] ?? "•"} ${esc(cr.compte.replace(/^Le /, ""))}</span>
              <span class="format f-${esc(cr.format.toLowerCase())}">${esc(FORMATS[cr.format] ?? cr.format)}</span>
            </div>
            ${cr.theme ? `<span class="etiquette">${esc(cr.theme)}</span>` : ""}
            <p>${esc(cr.idee)}</p>
            <button class="mini-garder pl-garder" data-slug="${esc(cr.slug)}" data-texte="${esc(`${FORMATS[cr.format] ?? cr.format} (${j.jour.toLowerCase()}) : ${cr.idee}`)}">⭐ Garder</button>
          </div>`).join("")}
      </section>`).join("")}
    <button class="bouton discret plein-large" id="pl-autre">🔄 Autres idées</button>`;
  $("#pl-autre", zone).onclick = () => go(false);
  for (const b of $$(".pl-garder", zone)) b.onclick = () => garderIdee(b.dataset.slug, b.dataset.texte, null, b);
  $("#pl-inv", zone).onclick = () => go(true);
}

// ---------- Légende ----------
const brouillon = { media: null, url: null, video: false, brief: "", ville: null, resultat: null };

/** Réduit une photo (1600 px max) et la renvoie en base64. */
function lirePhoto(fichier) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * k);
      cv.height = Math.round(img.height * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      ok({ mime: "image/jpeg", data: cv.toDataURL("image/jpeg", 0.85).split(",")[1] });
    };
    img.onerror = () => ko(new Error("Photo illisible"));
    img.src = URL.createObjectURL(fichier);
  });
}
function lireFichier(fichier) {
  return new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok({ mime: fichier.type || "video/mp4", data: String(r.result).split(",")[1] });
    r.onerror = () => ko(new Error("Fichier illisible"));
    r.readAsDataURL(fichier);
  });
}

function apercuMedia() {
  if (!brouillon.url) {
    return `<span class="depot-vide">
      <svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.7l1.3-2h5l1.3 2h1.7A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12.3" r="3.4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
      <b>Ajoute une photo ou une vidéo</b><small>Ou écris juste ce que tu veux mettre en avant</small></span>`;
  }
  return (brouillon.video ? `<video src="${brouillon.url}" muted playsinline autoplay loop></video>` : `<img src="${brouillon.url}" alt="">`) +
    `<span class="depot-changer">Changer</span>`;
}

function pageLegende(corps) {
  const c = compteCourant();
  const villes = etat.lieux.filter((l) => l.compte_slug === c.slug && l.ville).map((l) => l.ville).sort((a, b) => a.localeCompare(b, "fr"));
  if (!villes.includes(brouillon.ville)) brouillon.ville = villes[0] ?? null;
  corps.innerHTML = `
    <label class="depot-grand${brouillon.url ? " rempli" : ""}" id="depot">${apercuMedia()}<input type="file" id="fichier" accept="image/*,video/*"></label>
    ${villes.length > 1 ? `<div class="champ-label">Ville</div>
      <div class="puces" id="villes">${villes.map((v) => `<button class="puce${v === brouillon.ville ? " actif" : ""}">${esc(v)}</button>`).join("")}</div>` : ""}
    <div class="champ-label">Ce que tu veux mettre en avant <span>facultatif</span></div>
    <textarea id="brief" rows="2" placeholder="Ex : le nouveau burger, la terrasse qui rouvre…">${esc(brouillon.brief)}</textarea>
    <button class="bouton plein-large" id="ecrire">Écrire la légende</button>
    <div id="res-leg"></div>`;
  for (const b of $$("#villes .puce", corps)) {
    b.onclick = () => {
      brouillon.ville = b.textContent;
      $$("#villes .puce", corps).forEach((x) => x.classList.toggle("actif", x === b));
    };
  }
  $("#brief", corps).oninput = (e) => (brouillon.brief = e.target.value);
  $("#fichier", corps).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const video = f.type.startsWith("video/");
    if (video && f.size > 12 * 1024 * 1024) {
      toast("Vidéo trop lourde (12 Mo max) : envoie une capture de la vidéo à la place.", true);
      e.target.value = "";
      return;
    }
    if (brouillon.url) URL.revokeObjectURL(brouillon.url);
    Object.assign(brouillon, { url: URL.createObjectURL(f), video, media: null });
    const depot = $("#depot", corps);
    depot.classList.add("rempli");
    for (const n of [...depot.childNodes]) if (n.id !== "fichier") n.remove();
    depot.insertAdjacentHTML("afterbegin", apercuMedia());
    try {
      brouillon.media = video ? await lireFichier(f) : await lirePhoto(f);
    } catch (x) {
      toast(x.message, true);
    }
  };
  const res = $("#res-leg", corps);
  $("#ecrire", corps).onclick = (e) => occupe(e.currentTarget, async () => {
    const brief = brouillon.brief.trim();
    if (!brouillon.media && !brief) return toast("Ajoute une photo ou écris ce que tu veux mettre en avant.", true);
    res.innerHTML = `<div class="attente-texte"><span class="roue"></span>${brouillon.video ? "Je regarde la vidéo et j'écris… (jusqu'à 1 min)" : "J'écris la légende…"}</div>`;
    res.scrollIntoView({ behavior: "smooth", block: "nearest" });
    try {
      const r = await instaApi("legende", { slug: c.slug, ville: brouillon.ville, brief, media: brouillon.media });
      brouillon.resultat = { slug: c.slug, ville: brouillon.ville, r };
      afficherLegende(res, c);
    } catch (x) {
      res.innerHTML = `<div class="bloc-erreur"><p>${esc(x.message)}</p></div>`;
    }
  });
  if (brouillon.resultat?.slug === c.slug) afficherLegende(res, c);
}

const RETOUCHES = { "Plus courte": "Fais plus court.", "Plus drôle": "Plus drôle, avec une pointe d'humour.", "Plus simple": "Plus simple et plus direct.", "Autre version": "" };
function afficherLegende(res, c) {
  const { r, ville } = brouillon.resultat;
  res.innerHTML = `
    <div class="titre-section">Ta légende</div>
    ${r.manque?.length ? `<p class="alerte-douce">⚠️ Il manque ${esc(r.manque.join(" ; "))}</p>` : ""}
    <div class="apercu-insta">
      <div class="ai-tete"><span class="avatar">${PASTILLE[c.slug] ?? "•"}</span><b>${esc(c.ig_username ?? c.nom)}</b>${ville ? `<span class="meta">${esc(ville)}</span>` : ""}</div>
      ${brouillon.url ? (brouillon.video ? `<video class="ai-media" src="${brouillon.url}" muted playsinline autoplay loop></video>` : `<img class="ai-media" src="${brouillon.url}" alt="">`) : ""}
      <textarea id="leg" class="ai-texte" spellcheck="false">${esc(r.texte)}</textarea>
    </div>
    <button class="bouton plein-large" id="copier">📋 Copier la légende</button>
    <div class="champ-label">Retoucher</div>
    <div class="puces" id="retouches">${Object.keys(RETOUCHES).map((k) => `<button class="puce">${esc(k)}</button>`).join("")}</div>
    <div class="rangee"><input id="consigne" placeholder="Ou dis-moi quoi changer…"><button class="bouton discret" id="retoucher">OK</button></div>`;
  const ta = $("#leg", res);
  const ajuster = () => {
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + 2 + "px";
  };
  ta.oninput = () => {
    r.texte = ta.value;
    ajuster();
  };
  requestAnimationFrame(ajuster);
  $("#copier", res).onclick = async () => {
    if (await copier(ta.value, "Copiée ✅ Colle-la dans Insta.")) instaApi("legende_valider", { id: r.id, texte: ta.value }).catch(() => {});
  };
  const retoucher = (bouton, consigne) => occupe(bouton, async () => {
    try {
      const n = await instaApi("legende_retouche", { id: r.id, texte: ta.value, consigne });
      brouillon.resultat = { ...brouillon.resultat, r: n };
      afficherLegende(res, c);
      toast("Nouvelle version ✨");
    } catch (x) {
      toast(x.message, true);
    }
  });
  for (const b of $$("#retouches .puce", res)) b.onclick = () => retoucher(b, RETOUCHES[b.textContent] || undefined);
  $("#retoucher", res).onclick = (e) => {
    const consigne = $("#consigne", res).value.trim();
    if (!consigne) return toast("Écris ce que tu veux changer.", true);
    retoucher(e.currentTarget, consigne);
  };
}

// ---------- Stats ----------
const COULEURS = { "chien-fou": "#141414", "chien-jaune": "#b08a3e", "chat-vert": "#3f6b45", barback: "#a33a2c" };
const sombreActif = () => document.documentElement.dataset.theme === "sombre";
const couleur = (s) => (s === "chien-fou" && sombreActif() ? "#efe7da" : COULEURS[s] ?? "#8a8174");
let periode = 7;
for (const b of $$("#choix-periode button")) {
  b.onclick = () => {
    $$("#choix-periode button").forEach((x) => x.classList.toggle("actif", x === b));
    periode = Number(b.dataset.jours);
    afficherChiffres();
    afficherAvisStats();
  };
}
async function chargerStats() {
  afficherChiffres();
  afficherAvisStats();
  afficherRecap();
  dessinerAbonnes();
}

const cacheChiffres = new Map();
function evolution(a, b) {
  if (a == null || b == null || !b) return "";
  const p = ((a - b) / b) * 100;
  if (Math.abs(p) < 0.5) return `<span class="evol">=</span>`;
  return `<span class="evol ${p > 0 ? "hausse" : "baisse"}">${p > 0 ? "▲" : "▼"} ${Math.abs(p).toFixed(0)} %</span>`;
}
async function afficherChiffres() {
  const slug = etat.compteStats;
  const zone = $("#zone-chiffres");
  const c = etat.comptes.find((x) => x.slug === slug);
  if (!c) return (zone.innerHTML = "");
  if (!c.ig_username) return (zone.innerHTML = `<div class="carte"><p class="sous">${esc(c.nom)} n'est pas encore connecté à Instagram.</p></div>`);
  const cle = `${slug}:${periode}`;
  const demande = { slug, periode };
  etat.demandeStats = demande;
  let r = cacheChiffres.get(cle);
  if (!r || Date.now() - r.t > 10 * 60_000) {
    zone.innerHTML = `<div class="carte">${attente(`Je récupère les chiffres des ${periode} derniers jours…`)}</div>`;
    try {
      r = { t: Date.now(), d: await instaApi("stats_periode", { slug, jours: periode }) };
      cacheChiffres.set(cle, r);
    } catch (x) {
      if (etat.demandeStats === demande) zone.innerHTML = `<div class="carte"><p class="erreur">${esc(x.message)}</p></div>`;
      return;
    }
  }
  if (etat.demandeStats !== demande) return; // l'utilisateur a changé de compte ou de période entre-temps
  const { courant: k, precedent: p, abonnes, publis } = r.d;
  const tuile = (libelle, v, avant) => `<div class="tuile"><div class="libelle">${libelle}</div><div class="chiffre">${n(v)}</div>${evolution(v, avant)}</div>`;
  const tri = [...publis].sort((a, b) => (b.vues ?? b.portee ?? 0) - (a.vues ?? a.portee ?? 0));
  zone.innerHTML = `<div class="carte">
    <div class="avis-tete"><h3 class="titre-carte">${esc(c.nom)} · ${periode} jours</h3><span class="meta">${abonnes != null ? `${n(abonnes)} abonnés` : ""}</span></div>
    <div class="tuiles">
      ${tuile("Vues", k.vues, p.vues)}
      ${tuile("Comptes touchés", k.portee, p.portee)}
      ${tuile("Interactions", k.interactions, p.interactions)}
      ${tuile("Visites du profil", k.visites, p.visites)}
      ${tuile("Nouveaux abonnés", k.abonnes_gagnes, p.abonnes_gagnes)}
      ${tuile("Publications", publis.length, null)}
    </div>
    <p class="meta">Comparé aux ${periode} jours d'avant.</p>
    ${tri.length ? `<div class="titre-section">Publications de la période</div>` + tri.map((m) => `<a class="publi" href="${esc(m.permalink)}" target="_blank" rel="noopener">
      ${m.image ? `<img src="${esc(m.image)}" alt="" loading="lazy">` : `<span class="vignette">${m.type === "Réel" ? "🎬" : "🖼"}</span>`}
      <span><b>${esc(m.type)}</b> · ${dateCourte(m.timestamp)} · <b>${n(m.vues ?? m.portee)}</b> ${m.vues != null ? "vues" : "comptes touchés"}
      <span class="chiffres" style="display:block">❤️ ${n(m.likes)} · 💬 ${n(m.comments)} · 🔁 ${n(m.partages)} · 🔖 ${n(m.enregistrements)}</span>
      <span class="meta" style="display:block">${esc((m.caption || "").normalize("NFKC").replace(/\s+/g, " ").slice(0, 70))}</span></span></a>`).join("") : `<p class="sous">Aucune publication sur la période.</p>`}
  </div>`;
}

async function dessinerAbonnes() {
  const depuis = new Date(Date.now() - 90 * 86400e3).toISOString().slice(0, 10);
  const { data } = await sb.from("insta_suivi").select("*").gte("jour", depuis).order("jour");
  const zone = $("#graphe-abonnes");
  const series = {};
  for (const r of data ?? []) if (r.followers != null) (series[r.compte_slug] ??= []).push({ t: new Date(r.jour).getTime(), v: r.followers });
  const slugs = Object.keys(series);
  if (!slugs.length) return (zone.innerHTML = `<p class="sous">Les relevés d'abonnés arrivent avec les stats de chaque semaine.</p>`);
  // Une courbe par compte, chacune sur son échelle : on montre l'évolution (en %), pas le niveau
  const W = 360, H = 190, M = { g: 46, d: 8, h: 10, b: 22 };
  const css = getComputedStyle(document.documentElement);
  const cLigne = css.getPropertyValue("--ligne").trim(), cDoux = css.getPropertyValue("--doux").trim();
  const ts = slugs.flatMap((s) => series[s].map((p) => p.t));
  const t0 = Math.min(...ts), t1 = Math.max(...ts) || t0 + 1;
  const evol = (s) => series[s].map((p) => ({ t: p.t, v: (p.v / series[s][0].v - 1) * 100 }));
  const vs = slugs.flatMap((s) => evol(s).map((p) => p.v));
  let v0 = Math.min(0, ...vs), v1 = Math.max(0.5, ...vs);
  const pad = (v1 - v0) * 0.12;
  v0 -= pad;
  v1 += pad;
  const x = (t) => M.g + ((t - t0) / Math.max(1, t1 - t0)) * (W - M.g - M.d);
  const y = (v) => M.h + (1 - (v - v0) / (v1 - v0)) * (H - M.h - M.b);
  const grad = [v0 + pad, 0, v1 - pad].map((v) => `<line x1="${M.g}" x2="${W - M.d}" y1="${y(v)}" y2="${y(v)}" stroke="${cLigne}" stroke-width="1" ${v === 0 ? "" : 'stroke-dasharray="3 4"'}/><text x="${M.g - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="${cDoux}">${v > 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")} %</text>`).join("");
  const courbes = slugs.map((s) => {
    const pts = evol(s);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    const der = pts[pts.length - 1];
    return `<path d="${d}" fill="none" stroke="${couleur(s)}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(der.t)}" cy="${y(der.v)}" r="3.5" fill="${couleur(s)}"/>`;
  }).join("");
  const dates = `<text x="${M.g}" y="${H - 6}" font-size="11" fill="${cDoux}">${dateCourte(new Date(t0).toISOString())}</text><text x="${W - M.d}" y="${H - 6}" font-size="11" fill="${cDoux}" text-anchor="end">${dateCourte(new Date(t1).toISOString())}</text>`;
  zone.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution des abonnés">${grad}${courbes}${dates}</svg>
    <div class="legende-graphe">${slugs.map((s) => {
      const p = series[s];
      const der = p[p.length - 1].v, diff = der - p[0].v;
      return `<span style="--c:${couleur(s)}">${esc(nomCourt(s))} · <b>${n(der)}</b> (${diff >= 0 ? "+" : "−"}${n(Math.abs(diff))})</span>`;
    }).join("")}</div>`;
}

// ---------- Mise en page de l'analyse de la semaine (texte du bot → cartes) ----------
const decoder = (html) => {
  const d = new DOMParser().parseFromString(`<p>${html}</p>`, "text/html");
  return (d.body.textContent ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
};
const premierLien = (html) => (html.match(/href="(https?:[^"]+)"/) ?? [])[1] ?? null;
const EMOJI_DEBUT = /^(\p{Extended_Pictographic}|\p{Emoji_Presentation})\uFE0F?\s*/u;
const sansEmoji = (t) => t.replace(EMOJI_DEBUT, "").trim();
const emojiDe = (t) => (t.match(EMOJI_DEBUT) ?? [""])[0].trim();

function puceEvol(t) {
  const m = t.match(/([+\-−])\s?(\d[\d\s,.]*)\s?%/);
  if (!m) return "";
  const hausse = m[1] === "+";
  return `<span class="evol ${hausse ? "hausse" : "baisse"}">${hausse ? "▲" : "▼"} ${esc(m[2].trim())} %</span>`;
}

/** « Label : valeur (détail) » → une ligne de stat. */
function ligneStat(emoji, morceau) {
  const i = morceau.indexOf(" : ");
  if (i < 0) return `<div class="stat-ligne"><span class="stat-ico">${emoji}</span><span class="stat-libelle">${esc(morceau)}</span></div>`;
  const libelle = morceau.slice(0, i).replace(/^./, (x) => x.toUpperCase());
  let valeur = morceau.slice(i + 3);
  let detail = "";
  const p = valeur.indexOf(" (");
  if (p > 0 && valeur.endsWith(")")) {
    detail = valeur.slice(p + 2, -1);
    valeur = valeur.slice(0, p);
  }
  const seulEvol = /^[+\-−]\s?\d[\d\s,.]*\s?%$/.test(detail.trim());
  return `<div class="stat-ligne"><span class="stat-ico">${emoji}</span>
    <span class="stat-libelle">${esc(libelle)}${detail && !seulEvol ? `<small>${esc(detail)}</small>` : ""}</span>
    <span class="stat-valeur${valeur.length > 12 ? " long" : ""}">${esc(valeur)}${detail ? puceEvol(detail) : ""}</span></div>`;
}

function rendreAnalyse(corps) {
  try {
    const blocs = String(corps ?? "").split(/\n\s*\n/).map((b) => b.split("\n").filter((l) => l.trim()));
    const out = [];
    let titre = "";
    for (const lignesHtml of blocs) {
      const lignes = lignesHtml.map(decoder);
      if (!lignes.length) continue;
      const tete = lignes[0];
      if (tete.startsWith("📊")) {
        titre = sansEmoji(tete);
        lignesHtml.shift();
        lignes.shift();
        if (!lignes.length) continue;
      }
      // Le top / le moins bon
      if (/^(🏆|🫥)/u.test(lignes[0])) {
        const bon = lignes[0].startsWith("🏆");
        const brut = sansEmoji(lignes[0]);
        const [nom, ...reste] = brut.split(" · ");
        const suite = reste.join(" · ");
        const coupe = suite.lastIndexOf(" : ");
        const quoi = coupe > 0 ? suite.slice(0, coupe) : suite;
        const chiffres = coupe > 0 ? suite.slice(coupe + 3).split(", ") : [];
        const lien = premierLien(lignesHtml.join(" "));
        const pourquoi = lignes.slice(1).filter((l) => l.startsWith("•")).map((l) => l.replace(/^•\s*/, ""));
        const sousTitre = lignes.slice(1).find((l) => !l.startsWith("•")) ?? "";
        out.push(`<div class="analyse-carte ${bon ? "bonne" : "moins"}">
          <div class="analyse-etiquette">${bon ? "🏆" : "🫥"} ${esc(nom)}</div>
          <div class="analyse-quoi">${lien ? `<a href="${esc(lien)}" target="_blank" rel="noopener">${esc(quoi)}</a>` : esc(quoi)}</div>
          ${chiffres.length ? `<div class="puces-chiffres">${chiffres.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}
          ${pourquoi.length ? `<div class="titre-section">${esc(sousTitre.replace(/:\s*$/, "").trim() || (bon ? "Pourquoi ça a marché" : "Pourquoi ça a moins marché"))}</div>
          <ul class="analyse-liste">${pourquoi.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        </div>`);
        continue;
      }
      // Listes « À refaire » / « À revoir »
      if (lignes.slice(1).length && lignes.slice(1).every((l) => l.startsWith("•"))) {
        const refaire = lignes[0].startsWith("🔁");
        out.push(`<div class="analyse-conseils ${refaire ? "refaire" : "revoir"}">
          <div class="titre-section">${esc(emojiDe(lignes[0]))} ${esc(sansEmoji(lignes[0]).replace(/:$/, ""))}</div>
          <ul class="analyse-liste">${lignes.slice(1).map((l) => `<li>${esc(l.replace(/^•\s*/, ""))}</li>`).join("")}</ul></div>`);
        continue;
      }
      // Bloc de chiffres (lignes « emoji Label : valeur »)
      if (lignes.some((l) => emojiDe(l) && l.includes(" : "))) {
        const rangs = [];
        let note = "";
        for (const l of lignes) {
          if (/^\(.*\)$/.test(l)) { note = l.slice(1, -1); continue; }
          const e = emojiDe(l) || "•";
          let morceaux = sansEmoji(l).split(" · ");
          // « carrousels 763 · réels 1 763 » : une seule valeur, on ne coupe pas
          if (morceaux.slice(1).some((m) => !sansEmoji(m).includes(" : ") && !/^dont /.test(sansEmoji(m)))) morceaux = [sansEmoji(l)];
          for (const [k, m] of morceaux.entries()) {
            const em = k === 0 ? e : (emojiDe(m) || "");
            const texte = sansEmoji(m);
            // « dont 59 % de non-abonnés » : précision de la ligne d'avant
            if (!texte.includes(" : ") && rangs.length) {
              rangs[rangs.length - 1] = rangs[rangs.length - 1].replace("</span>\n    <span class=\"stat-valeur\">", `<small>${esc(texte)}</small></span>\n    <span class="stat-valeur">`);
              continue;
            }
            rangs.push(ligneStat(em, texte));
          }
        }
        out.push(`<div class="analyse-stats">${rangs.join("")}${note ? `<p class="meta">${esc(note)}</p>` : ""}</div>`);
        continue;
      }
      out.push(`<p class="analyse-texte">${esc(lignes.join(" "))}</p>`);
    }
    if (!out.length) return htmlSur(corps);
    return `${titre ? `<div class="analyse-titre">${esc(titre)}</div>` : ""}${out.join("")}`;
  } catch {
    return htmlSur(corps);
  }
}

async function afficherRecap() {
  const slug = etat.compteStats;
  const zone = $("#zone-stats");
  if (!slug) return (zone.innerHTML = "");
  const c = etat.comptes.find((x) => x.slug === slug);
  const { data } = await sb.from("app_fil").select("*").eq("type", "stats").eq("cle", slug).order("created_at", { ascending: false }).limit(1);
  const r = data?.[0];
  zone.innerHTML = `<div class="carte">
    <div class="avis-tete"><h3 class="titre-carte">Analyse de la semaine</h3><button class="bouton discret petit" id="maj-stats">🔄 Actualiser</button></div>
    ${r ? `<p class="meta">Analyse du ${new Date(r.created_at).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</p><div class="resultat">${rendreAnalyse(r.corps)}</div>`
      : `<p class="sous">${c?.ig_username ? "Pas encore d'analyse ici : appuie sur Actualiser (environ 1 min)." : "Ce compte n'est pas encore connecté à Instagram."}</p>`}
  </div>`;
  $("#maj-stats").onclick = (e) => occupe(e.currentTarget, async () => {
    const res = $(".resultat", zone) ?? zone.firstElementChild;
    res.insertAdjacentHTML("beforeend", attente("Je récupère les stats et je regarde les publis… (jusqu'à 2 min)"));
    try {
      await instaApi("stats", { slug, jours: 7 });
      afficherRecap();
    } catch (x) {
      toast(x.message, true);
      afficherRecap();
    }
  });
}

async function _chargerTopAncien() {
  const depuis = new Date(Date.now() - 30 * 86400e3).toISOString();
  const { data } = await sb.from("insta_stats").select("*").gte("posted_at", depuis).order("snapshot_date", { ascending: false }).limit(400);
  const parMedia = new Map();
  for (const m of data ?? []) if (!parMedia.has(m.media_id)) parMedia.set(m.media_id, m);
  const top = [...parMedia.values()].sort((a, b) => (b.views ?? b.reach ?? 0) - (a.views ?? a.reach ?? 0)).slice(0, 10);
  const zone = $("#top-publis");
  if (!top.length) return (zone.innerHTML = `<p class="sous">Les publis apparaissent ici après la première analyse de stats.</p>`);
  zone.innerHTML = top.map((m) => `<a class="ligne-top" href="${esc(m.permalink)}" target="_blank" rel="noopener">
    <span>${PASTILLE[m.compte_slug] ?? "•"} ${m.product_type === "REELS" ? "Réel" : m.media_type === "CAROUSEL_ALBUM" ? "Carrousel" : "Post"} · ${esc((m.caption ?? "").replace(/\s+/g, " ").slice(0, 46))}…</span>
    <b>${n(m.views ?? m.reach)}</b>
    <span class="chiffres">${dateCourte(m.posted_at)} · ❤️ ${n(m.likes)} · 🔁 ${n(m.shares)} · 🔖 ${n(m.saved)}</span><span class="chiffres">vues</span></a>`).join("");
}

// =====================================================================
// ACTIVITÉ
// =====================================================================
const ICONES = { avis: "⚠️", verif: "🤔", auto: "✅", erreur: "❌", stats: "📊", planning: "📅", commentaire: "💬", rappel: "☀️", info: "🐾" };
async function chargerActivite(silencieux = false) {
  const { data } = await sb.from("app_fil").select("*").neq("type", "stats").order("created_at", { ascending: false }).limit(60);
  const items = data ?? [];
  const nouveaux = items.filter((f) => new Date(f.created_at).getTime() > etat.derniereVueActivite);
  $("#badge-activite").hidden = etat.vue === "activite" || !nouveaux.length;
  if (silencieux && etat.vue !== "activite") return;
  const zone = $("#liste-activite");
  if (!items.length) return (zone.innerHTML = vide("Ici s'affiche tout ce qui se passe : avis, réponses auto, commentaires, erreurs."));
  zone.innerHTML = items.map((f) => `
    <button class="carte evt" data-onglet="${esc(f.type === "info" && /stats/i.test(f.titre) ? "stats" : f.onglet)}">
      <span class="evt-ico">${ICONES[f.type] ?? "🐾"}</span>
      <span><span class="evt-titre">${esc(f.titre.replace(/^\p{Extended_Pictographic}️?\s*/u, ""))}</span>
      <span class="meta"> · ${ilYa(f.created_at)}</span>
      ${f.corps ? `<div class="evt-corps">${htmlSur(f.corps)}</div>` : ""}</span>
    </button>`).join("");
  for (const b of $$("[data-onglet]", zone)) b.onclick = (e) => {
    if (e.target.closest("a")) return;
    const cible = b.dataset.onglet;
    if (VUES.includes(cible) && cible !== "activite") aller(cible);
  };
}

// =====================================================================
// RÉGLAGES · NOTIFICATIONS
// =====================================================================
function b64VersOctets(s) {
  const p = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
}

async function majNotifs() {
  const txt = $("#etat-notifs");
  const btn = $("#activer-notifs");
  const test = $("#tester-notifs");
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    txt.textContent = estIOS && !installee()
      ? "Les notifications ne marchent que si l'app est ouverte depuis l'écran d'accueil."
      : "Ce navigateur ne gère pas les notifications.";
    btn.hidden = true;
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const abo = await reg.pushManager.getSubscription();
  if (Notification.permission === "denied") {
    txt.textContent = "Notifications bloquées. Va dans Réglages > Notifications > La Meute pour les autoriser.";
    btn.hidden = true;
    test.hidden = true;
  } else if (abo && Notification.permission === "granted") {
    txt.textContent = "✅ Activées sur cet appareil.";
    btn.hidden = true;
    test.hidden = false;
    // On s'assure que l'abonnement est bien enregistré
    enregistrerAbo(abo).catch(() => {});
  } else {
    txt.textContent = "Avis négatifs, commentaires, rappels du jour, erreurs : reçois une alerte dès qu'il se passe quelque chose.";
    btn.hidden = false;
    test.hidden = true;
  }
}

async function enregistrerAbo(abo) {
  const j = abo.toJSON();
  const { error } = await sb.from("app_push_abos").upsert({
    endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent.slice(0, 200), user_id: etat.session.user.id, email: etat.moi.email,
  });
  if (error) throw new Error(error.message);
}

$("#activer-notifs").onclick = (e) => occupe(e.currentTarget, async () => {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error("Notifications refusées.");
    const reg = await navigator.serviceWorker.ready;
    const abo = (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64VersOctets(VAPID) }));
    await enregistrerAbo(abo);
    await api("meute-app?job=test", {}, 30_000);
    toast("Notifications activées ✅");
  } catch (x) {
    toast(x.message, true);
  }
  majNotifs();
});

$("#tester-notifs").onclick = (e) => occupe(e.currentTarget, async () => {
  try {
    const r = await api("meute-app?job=test", {}, 30_000);
    toast(r.envoyes ? "Notif envoyée, elle arrive 📲" : "Aucun appareil abonné : réactive les notifications.", !r.envoyes);
  } catch (x) {
    toast(x.message, true);
  }
});

$("#form-nom").onsubmit = async (e) => {
  e.preventDefault();
  const prenom = String(new FormData(e.target).get("prenom")).trim().slice(0, 30);
  if (!prenom) return;
  const { error } = await sb.from("app_membres").update({ prenom }).ilike("email", etat.moi.email);
  if (error) return toast(error.message, true);
  etat.moi.prenom = prenom;
  $("#prenom").textContent = prenom;
  $("#initiale").textContent = prenom.charAt(0).toUpperCase();
  toast("C'est noté ✅");
};

function pucesReglage(sel, cle) {
  for (const b of $$(`${sel} .puce`)) {
    b.classList.toggle("actif", b.dataset.v === prefs[cle]);
    b.onclick = () => {
      prefs[cle] = b.dataset.v;
      enregistrerPrefs();
      $$(`${sel} .puce`).forEach((x) => x.classList.toggle("actif", x === b));
      if (cle === "theme" || cle === "taille") dessinerAbonnes();
    };
  }
}
pucesReglage("#choix-theme", "theme");
pucesReglage("#choix-taille", "taille");
pucesReglage("#choix-demarrage", "demarrage");

const TYPES_NOTIFS = [
  ["avis", "Avis négatifs", "dès qu'un nouvel avis 1-3★ arrive"],
  ["verif", "Avis à vérifier", "4-5★ avec une critique"],
  ["auto", "Réponses auto", "le récap des réponses publiées le matin"],
  ["commentaire", "Commentaires Insta", "sans réponse"],
  ["rappel", "À poster aujourd'hui", "à 10 h et à 16 h s'il reste des publis"],
  ["info", "Infos", "stats de la semaine prêtes, Gemini saturé…"],
  ["todo", "Listes", "rappels des tâches à 9 h 30, 12 h 30, 15 h 30, 18 h 30, ou à l'heure choisie"],
  ["erreur", "Erreurs", "publication ratée, connexion Insta à refaire…"],
];
function dessinerTypesNotifs() {
  const zone = $("#types-notifs");
  const n = etat.moi?.notifs ?? {};
  zone.innerHTML = `<div class="titre-section">Je veux être prévenu pour</div>` + TYPES_NOTIFS.map(([k, titre, detail]) => `
    <label class="reglage"><span>${titre}<small>${detail}</small></span>
      <span class="interrupteur"><input type="checkbox" data-type="${k}" ${n[k] === false ? "" : "checked"}><span></span></span></label>`).join("");
  for (const c of $$("input[data-type]", zone)) {
    c.onchange = async () => {
      etat.moi.notifs = { ...etat.moi.notifs, [c.dataset.type]: c.checked };
      const { error } = await sb.from("app_membres").update({ notifs: etat.moi.notifs }).ilike("email", etat.moi.email);
      if (error) toast(error.message, true);
    };
  }
}

$("#form-changer-mdp").onsubmit = async (e) => {
  e.preventDefault();
  const password = String(new FormData(e.target).get("password"));
  const { error } = await sb.auth.updateUser({ password });
  if (error) return toast(error.message, true);
  e.target.reset();
  toast("Mot de passe changé ✅");
};

$("#deconnexion").onclick = async () => {
  if (!confirm("Se déconnecter ?")) return;
  const reg = await navigator.serviceWorker?.ready.catch(() => null);
  const abo = await reg?.pushManager?.getSubscription().catch(() => null);
  if (abo) await sb.from("app_push_abos").delete().eq("endpoint", abo.endpoint);
  await sb.auth.signOut();
};

demarrer();

// =====================================================================
// LISTES (to-do)
// =====================================================================
const EMOJIS_LISTE = ["📝", "📸", "🎬", "🛒", "💡", "📅", "🍽️", "⭐", "🔥", "📦"];
const listesEtat = { listes: [], taches: [], prenoms: new Map(), ouverte: null, cochesSession: new Set(), voirTerminees: false, charge: false };
const aujourdhuiParis = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const decalerJour = (iso, n) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const moiEmail = () => (etat.moi?.email ?? "").toLowerCase();
const estAMoi = (l) => String(l.proprietaire).toLowerCase() === moiEmail();

async function chargerListes() {
  const [{ data: listes }, { data: taches }, { data: membres }] = await Promise.all([
    sb.from("app_listes").select("*").order("created_at"),
    sb.from("app_taches").select("*").order("ordre"),
    listesEtat.prenoms.size ? Promise.resolve({ data: null }) : sb.from("app_membres").select("email,prenom"),
  ]);
  if (membres) listesEtat.prenoms = new Map(membres.map((m) => [String(m.email).toLowerCase(), m.prenom]));
  listesEtat.listes = listes ?? [];
  listesEtat.taches = taches ?? [];
  listesEtat.charge = true;
  if (listesEtat.ouverte && !listesEtat.listes.some((l) => l.id === listesEtat.ouverte)) {
    fermerListe();
    toast("Cette liste a été supprimée.");
  }
  dessinerListes();
  if (listesEtat.ouverte) dessinerListe();
}

const tachesDe = (id) => listesEtat.taches.filter((t) => t.liste_id === id);
const aFaireDuJour = () => {
  const j = aujourdhuiParis();
  return listesEtat.taches.filter((t) => !t.fait && t.echeance && t.echeance <= j);
};

function libelleDate(t) {
  if (!t.echeance) return null;
  const j = aujourdhuiParis();
  const h = t.heure ? ` · ${t.heure.slice(0, 5).replace(":", " h ")}` : "";
  let txt;
  if (t.echeance === j) txt = "Aujourd'hui";
  else if (t.echeance === decalerJour(j, 1)) txt = "Demain";
  else if (t.echeance === decalerJour(j, -1)) txt = "Hier";
  else {
    txt = new Date(t.echeance + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    txt = txt.charAt(0).toUpperCase() + txt.slice(1);
  }
  const etatDate = t.fait ? "" : t.echeance < j ? " retard" : t.echeance === j ? " jour" : "";
  return `<span class="date-tache${etatDate}">${t.echeance < j && !t.fait ? "En retard · " : ""}${esc(txt + h)}</span>`;
}

// ---------- Accueil ----------
function dessinerListes() {
  const nbJour = aFaireDuJour().length;
  $("#badge-listes").textContent = nbJour;
  $("#badge-listes").hidden = !nbJour;
  const restantes = listesEtat.taches.filter((t) => !t.fait).length;
  $("#sous-listes").textContent = listesEtat.listes.length ? (restantes ? `${restantes} tâche${restantes > 1 ? "s" : ""} à faire` : "Tout est fait 👌") : "";

  // Bloc « à faire aujourd'hui » : toutes listes confondues
  const jour = aFaireDuJour().sort((a, b) => a.echeance.localeCompare(b.echeance) || (a.heure ?? "99").localeCompare(b.heure ?? "99"));
  $("#bloc-jour").innerHTML = jour.length ? `
    <div class="tete-section"><h3>Aujourd'hui <span class="compteur">${jour.length}</span></h3></div>
    <div class="groupe">${jour.map((t) => ligneTache(t, true)).join("")}</div>` : "";
  brancherTaches($("#bloc-jour"));

  const zone = $("#liste-listes");
  if (!listesEtat.listes.length) {
    zone.innerHTML = `<div class="vide-listes">
      <span>📝</span><b>Pas encore de liste</b><p>Crée autant de listes que tu veux : privées pour toi, ou partagées avec l'équipe.</p>
      <button class="bouton" id="premiere-liste">Créer une liste</button></div>`;
    $("#premiere-liste").onclick = nouvelleListe;
    return;
  }
  const mes = listesEtat.listes;
  zone.innerHTML = `<div class="tete-section"><h3>Mes listes</h3></div>` + mes.map((l) => {
    const ts = tachesDe(l.id);
    const faites = ts.filter((t) => t.fait).length;
    const retard = ts.filter((t) => !t.fait && t.echeance && t.echeance < aujourdhuiParis()).length;
    const pct = ts.length ? Math.round((faites / ts.length) * 100) : 0;
    const qui = estAMoi(l) ? "" : ` · de ${esc(listesEtat.prenoms.get(String(l.proprietaire).toLowerCase()) ?? "l'équipe")}`;
    return `<button class="carte-liste" data-liste="${l.id}">
      <span class="cl-emoji">${esc(l.emoji || "📝")}</span>
      <span class="cl-texte">
        <b>${esc(l.titre)}</b>
        <small>${l.privee ? "🔒 Privée" : "👥 Partagée"}${qui} · ${ts.length ? (faites === ts.length ? "tout est fait ✅" : `${ts.length - faites} à faire`) : "vide"}${retard ? ` · <em>${retard} en retard</em>` : ""}</small>
        ${ts.length ? `<span class="cl-barre"><i style="width:${pct}%"></i></span>` : ""}
      </span>
      <svg class="chevron" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>`;
  }).join("");
  for (const b of $$("[data-liste]", zone)) b.onclick = () => ouvrirListe(b.dataset.liste);
}

function ligneTache(t, avecListe = false) {
  const l = listesEtat.listes.find((x) => x.id === t.liste_id);
  const par = t.fait && t.fait_par && !listesEtat.cochesSession.has(t.id) ? `<span class="meta"> · fait par ${esc(t.fait_par)}</span>` : "";
  return `<div class="tache${t.fait ? " fait" : ""}" data-tache="${t.id}">
    <button class="case${t.fait ? " coche" : ""}" aria-label="Cocher">${t.fait ? COCHE : ""}</button>
    <button class="tache-texte"><span class="tt">${esc(t.texte)}</span>
      ${avecListe || libelleDate(t) || par || t.lien ? `<span class="tache-meta">${avecListe && l ? `<span class="meta">${esc(l.emoji || "📝")} ${esc(l.titre)}</span>` : ""}${libelleDate(t) ?? ""}${par}${t.lien ? `<span class="lien-tache" data-lien="${esc(t.lien)}">Voir l'inspi ↗</span>` : ""}</span>` : ""}
    </button>
  </div>`;
}

function brancherTaches(zone) {
  for (const el of $$("[data-tache]", zone)) {
    const id = el.dataset.tache;
    $(".case", el).onclick = () => cocher(id);
    $(".tache-texte", el).onclick = (e) => {
      const lien = e.target.closest("[data-lien]");
      if (lien) return window.open(lien.dataset.lien, "_blank", "noopener");
      modifierTache(id);
    };
  }
}

async function cocher(id) {
  const t = listesEtat.taches.find((x) => x.id === id);
  if (!t) return;
  const fait = !t.fait;
  Object.assign(t, { fait, fait_par: fait ? etat.moi.prenom : null, fait_le: fait ? new Date().toISOString() : null });
  if (fait) listesEtat.cochesSession.add(id);
  dessinerListes();
  if (listesEtat.ouverte) dessinerListe();
  const { error } = await sb.from("app_taches").update({ fait, fait_par: t.fait_par, fait_le: t.fait_le }).eq("id", id);
  if (error) {
    toast(error.message, true);
    chargerListes();
  }
}

// ---------- Page d'une liste ----------
function ouvrirListe(id) {
  listesEtat.ouverte = id;
  listesEtat.cochesSession.clear();
  listesEtat.voirTerminees = false;
  $("#listes-accueil").hidden = true;
  const page = $("#page-liste");
  page.hidden = false;
  animer(page, "entre");
  if (!history.state?.liste) history.pushState({ liste: id }, "", location.hash);
  window.scrollTo({ top: 0 });
  dessinerListe(true);
}
function fermerListe(depuisHistorique = false) {
  if (!listesEtat.ouverte) return;
  listesEtat.ouverte = null;
  listesEtat.cochesSession.clear();
  $("#page-liste").hidden = true;
  $("#page-liste").innerHTML = "";
  const acc = $("#listes-accueil");
  acc.hidden = false;
  animer(acc, "revient");
  dessinerListes();
  if (!depuisHistorique && history.state?.liste) history.back();
  window.scrollTo({ top: 0 });
}
glisserPourRevenir($("#page-liste"), () => fermerListe());

let dateNouvelle = { echeance: null, heure: null };
function dessinerListe(premiere = false) {
  const l = listesEtat.listes.find((x) => x.id === listesEtat.ouverte);
  if (!l) return;
  const page = $("#page-liste");
  const ts = tachesDe(l.id);
  const visibles = ts.filter((t) => !t.fait || listesEtat.cochesSession.has(t.id));
  const terminees = ts.filter((t) => t.fait && !listesEtat.cochesSession.has(t.id));
  const faites = ts.filter((t) => t.fait).length;
  // On garde ce qui est en train d'être tapé si la liste se redessine (synchro)
  const saisie = $("#nouvelle-tache", page)?.value ?? "";
  const focus = document.activeElement?.id === "nouvelle-tache";
  page.innerHTML = `
    <div class="retour-barre barre-double">
      <button class="retour" id="retour-liste"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>Listes</button>
      <button class="lien-action" id="menu-liste">Modifier</button>
    </div>
    <header class="page-tete">
      <h2><span class="page-icone">${esc(l.emoji || "📝")}</span>${esc(l.titre)}</h2>
      <p class="sous">${l.privee ? "🔒 Privée · toi seul y as accès" : `👥 Partagée avec l'équipe${estAMoi(l) ? "" : ` · créée par ${esc(listesEtat.prenoms.get(String(l.proprietaire).toLowerCase()) ?? "?")}`}`}${ts.length ? ` · ${faites}/${ts.length} faites` : ""}</p>
    </header>
    <form class="ajout-tache" id="form-tache" autocomplete="off">
      <input id="nouvelle-tache" placeholder="Ajouter une tâche…" maxlength="300" enterkeyhint="done">
      <button type="button" class="bouton-rond${dateNouvelle.echeance ? " actif" : ""}" id="choisir-date" aria-label="Date">
        <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
      </button>
      <button type="submit" class="bouton-rond plein" aria-label="Ajouter"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
    </form>
    <div class="choix-date" id="choix-date" ${dateNouvelle.ouvert ? "" : "hidden"}>
      <div class="puces petites">
        <button type="button" class="puce" data-j="0">Aujourd'hui</button>
        <button type="button" class="puce" data-j="1">Demain</button>
        <button type="button" class="puce" data-j="lundi">Lundi</button>
        <button type="button" class="puce" data-j="aucune">Sans date</button>
      </div>
      <div class="rangee dates-precises">
        <label>Jour<input type="date" id="date-precise" value="${dateNouvelle.echeance ?? ""}"></label>
        <label>Heure <span>facultatif</span><input type="time" id="heure-precise" value="${dateNouvelle.heure ?? ""}"></label>
      </div>
    </div>
    ${dateNouvelle.echeance ? `<p class="date-choisie">📅 ${libelleDate({ echeance: dateNouvelle.echeance, heure: dateNouvelle.heure, fait: false })}</p>` : ""}
    <div class="groupe taches" id="taches">${visibles.length ? visibles.map((t) => ligneTache(t)).join("") : `<p class="vide-taches">${ts.length ? "Tout est fait ✅" : "Ajoute ta première tâche juste au-dessus."}</p>`}</div>
    ${terminees.length ? `<button class="voir-terminees" id="voir-terminees">${listesEtat.voirTerminees ? "Masquer" : "Voir"} les terminées (${terminees.length})</button>
      ${listesEtat.voirTerminees ? `<div class="groupe taches terminees">${terminees.slice().reverse().map((t) => ligneTache(t)).join("")}</div>` : ""}` : ""}`;
  $("#retour-liste").onclick = () => fermerListe();
  $("#menu-liste").onclick = () => menuListe(l);
  brancherTaches(page);
  const champ = $("#nouvelle-tache");
  champ.value = saisie;
  if (focus) champ.focus();
  $("#choisir-date").onclick = () => {
    dateNouvelle.ouvert = !dateNouvelle.ouvert;
    $("#choix-date").hidden = !dateNouvelle.ouvert;
  };
  for (const b of $$("#choix-date [data-j]")) {
    b.onclick = () => {
      const j = aujourdhuiParis();
      const v = b.dataset.j;
      if (v === "aucune") dateNouvelle = { echeance: null, heure: null, ouvert: false };
      else if (v === "lundi") {
        const jourSem = new Date(j + "T12:00:00Z").getUTCDay();
        dateNouvelle = { ...dateNouvelle, echeance: decalerJour(j, ((8 - jourSem) % 7) || 7), ouvert: false };
      } else dateNouvelle = { ...dateNouvelle, echeance: decalerJour(j, Number(v)), ouvert: false };
      dessinerListe();
      $("#nouvelle-tache").focus();
    };
  }
  $("#date-precise").onchange = (e) => {
    dateNouvelle = { ...dateNouvelle, echeance: e.target.value || null };
    dessinerListe();
  };
  $("#heure-precise").onchange = (e) => {
    dateNouvelle = { ...dateNouvelle, heure: e.target.value || null, echeance: dateNouvelle.echeance ?? (e.target.value ? aujourdhuiParis() : null) };
    dessinerListe();
  };
  $("#form-tache").onsubmit = async (e) => {
    e.preventDefault();
    const texte = champ.value.trim();
    if (!texte) return;
    champ.value = "";
    const ligne = { liste_id: l.id, texte, echeance: dateNouvelle.echeance, heure: dateNouvelle.echeance ? dateNouvelle.heure : null };
    dateNouvelle = { echeance: null, heure: null, ouvert: false };
    const { data, error } = await sb.from("app_taches").insert(ligne).select().single();
    if (error) return toast(error.message, true);
    if (!listesEtat.taches.some((t) => t.id === data.id)) listesEtat.taches.push(data);
    dessinerListe();
    dessinerListes();
    $("#nouvelle-tache").focus();
  };
  const vt = $("#voir-terminees");
  if (vt) vt.onclick = () => {
    listesEtat.voirTerminees = !listesEtat.voirTerminees;
    dessinerListe();
  };
  if (premiere && !ts.length) champ.focus();
}

// ---------- Modifier une tâche ----------
function modifierTache(id) {
  const t = listesEtat.taches.find((x) => x.id === id);
  if (!t) return;
  etat.feuille = { type: "tache", id };
  const c = ouvrirFeuille(`
    <h2>Modifier la tâche</h2>
    <textarea id="t-texte" rows="3" maxlength="300">${esc(t.texte)}</textarea>
    <div class="puces petites" id="t-raccourcis">
      <button class="puce" data-j="0">Aujourd'hui</button>
      <button class="puce" data-j="1">Demain</button>
      <button class="puce" data-j="aucune">Sans date</button>
    </div>
    <div class="rangee dates-precises">
      <label>Jour<input type="date" id="t-date" value="${t.echeance ?? ""}"></label>
      <label>Heure <span>facultatif</span><input type="time" id="t-heure" value="${t.heure?.slice(0, 5) ?? ""}"></label>
    </div>
    <p class="aide">${t.heure ? "Notif à l'heure choisie ce jour-là." : "Sans heure : rappel à 9 h 30, 12 h 30, 15 h 30 et 18 h 30 tant que ce n'est pas fait (dès le jour choisi s'il y a une date)."}</p>
    <div class="actions">
      <button class="bouton plein-large" id="t-ok">Enregistrer</button>
      <button class="bouton danger plein-large" id="t-suppr">Supprimer la tâche</button>
    </div>`);
  for (const b of $$("#t-raccourcis .puce", c)) {
    b.onclick = () => {
      const v = b.dataset.j;
      $("#t-date", c).value = v === "aucune" ? "" : decalerJour(aujourdhuiParis(), Number(v));
      if (v === "aucune") $("#t-heure", c).value = "";
    };
  }
  $("#t-ok", c).onclick = (e) => occupe(e.currentTarget, async () => {
    const texte = $("#t-texte", c).value.trim();
    if (!texte) return toast("La tâche est vide.", true);
    const echeance = $("#t-date", c).value || null;
    const heure = echeance ? $("#t-heure", c).value || null : null;
    const maj = { texte, echeance, heure, ...(heure !== t.heure?.slice(0, 5) || echeance !== t.echeance ? { rappel_heure_envoye: null } : {}) };
    const { error } = await sb.from("app_taches").update(maj).eq("id", id);
    if (error) return toast(error.message, true);
    Object.assign(t, maj);
    fermerFeuille();
    dessinerListes();
    if (listesEtat.ouverte) dessinerListe();
  });
  $("#t-suppr", c).onclick = (e) => occupe(e.currentTarget, async () => {
    const { error } = await sb.from("app_taches").delete().eq("id", id);
    if (error) return toast(error.message, true);
    listesEtat.taches = listesEtat.taches.filter((x) => x.id !== id);
    fermerFeuille();
    dessinerListes();
    if (listesEtat.ouverte) dessinerListe();
  });
}

// ---------- Créer / modifier une liste ----------
function formulaireListe(l) {
  const moi = !l || estAMoi(l);
  return `
    <input id="l-titre" placeholder="Nom de la liste (ex : Tournage de jeudi)" maxlength="80" value="${esc(l?.titre ?? "")}">
    <div class="champ-label">Icône</div>
    <div class="emojis" id="l-emojis">${EMOJIS_LISTE.map((e) => `<button type="button" class="${(l?.emoji || "📝") === e ? "actif" : ""}">${e}</button>`).join("")}</div>
    <div class="champ-label">Qui y a accès ?</div>
    ${moi ? `<div class="choix-acces" id="l-acces">
      <button type="button" data-privee="0" class="${l?.privee ? "" : "actif"}"><span>👥</span><b>Partagée</b><small>Toute l'équipe la voit, peut ajouter et cocher</small></button>
      <button type="button" data-privee="1" class="${l?.privee ? "actif" : ""}"><span>🔒</span><b>Privée</b><small>Toi seul y as accès</small></button>
    </div>` : `<p class="aide">👥 Partagée · seul ${esc(listesEtat.prenoms.get(String(l.proprietaire).toLowerCase()) ?? "son créateur")} peut changer qui y a accès.</p>`}`;
}
function lireFormulaire(c) {
  return {
    titre: $("#l-titre", c).value.trim(),
    emoji: $("#l-emojis .actif", c)?.textContent ?? "📝",
    privee: $("#l-acces .actif", c) ? $("#l-acces .actif", c).dataset.privee === "1" : undefined,
  };
}
function brancherFormulaire(c) {
  for (const b of $$("#l-emojis button", c)) b.onclick = () => $$("#l-emojis button", c).forEach((x) => x.classList.toggle("actif", x === b));
  for (const b of $$("#l-acces button", c)) b.onclick = () => $$("#l-acces button", c).forEach((x) => x.classList.toggle("actif", x === b));
}

function nouvelleListe() {
  etat.feuille = { type: "liste" };
  const c = ouvrirFeuille(`<h2>Nouvelle liste</h2>${formulaireListe(null)}
    <div class="actions"><button class="bouton plein-large" id="l-creer">Créer la liste</button></div>`);
  brancherFormulaire(c);
  setTimeout(() => $("#l-titre", c).focus(), 250);
  $("#l-creer", c).onclick = (e) => occupe(e.currentTarget, async () => {
    const f = lireFormulaire(c);
    if (!f.titre) return toast("Donne un nom à la liste.", true);
    const { data, error } = await sb.from("app_listes").insert({ titre: f.titre, emoji: f.emoji, privee: !!f.privee }).select().single();
    if (error) return toast(error.message, true);
    if (!listesEtat.listes.some((x) => x.id === data.id)) listesEtat.listes.push(data);
    fermerFeuille();
    dessinerListes();
    ouvrirListe(data.id);
  });
}

function menuListe(l) {
  etat.feuille = { type: "liste", id: l.id };
  const c = ouvrirFeuille(`<h2>Modifier la liste</h2>${formulaireListe(l)}
    <div class="actions">
      <button class="bouton plein-large" id="l-ok">Enregistrer</button>
      ${estAMoi(l) ? `<button class="bouton danger plein-large" id="l-suppr">Supprimer la liste</button>` : ""}
    </div>`);
  brancherFormulaire(c);
  $("#l-ok", c).onclick = (e) => occupe(e.currentTarget, async () => {
    const f = lireFormulaire(c);
    if (!f.titre) return toast("Donne un nom à la liste.", true);
    const maj = { titre: f.titre, emoji: f.emoji, ...(f.privee === undefined ? {} : { privee: f.privee }) };
    const { error } = await sb.from("app_listes").update(maj).eq("id", l.id);
    if (error) return toast(error.message, true);
    Object.assign(l, maj);
    fermerFeuille();
    dessinerListe();
    dessinerListes();
  });
  const suppr = $("#l-suppr", c);
  if (suppr) {
    let confirme = false;
    suppr.onclick = (e) => {
      if (!confirme) {
        confirme = true;
        const n = tachesDe(l.id).length;
        suppr.textContent = `Confirmer : supprimer${n ? ` avec ses ${n} tâche${n > 1 ? "s" : ""}` : ""}`;
        suppr.classList.add("confirmer");
        return;
      }
      occupe(e.currentTarget, async () => {
        const { error } = await sb.from("app_listes").delete().eq("id", l.id);
        if (error) return toast(error.message, true);
        listesEtat.listes = listesEtat.listes.filter((x) => x.id !== l.id);
        listesEtat.taches = listesEtat.taches.filter((x) => x.liste_id !== l.id);
        fermerFeuille();
        fermerListe();
        toast("Liste supprimée");
      });
    };
  }
}
$("#nouvelle-liste").onclick = nouvelleListe;


// =====================================================================
// FACE ID (clé d'accès de l'iPhone, vérifiée sur le téléphone)
// =====================================================================
const faceId = { cacheLe: 0, verrouille: false, dispo: null };
const octetsAleatoires = (n) => crypto.getRandomValues(new Uint8Array(n));
const versB64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const depuisB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const cleFaceId = () => {
  try {
    return JSON.parse(localStorage.getItem("meute:faceid") || "null");
  } catch {
    return null;
  }
};

async function faceIdDispo() {
  if (faceId.dispo !== null) return faceId.dispo;
  try {
    faceId.dispo = !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch {
    faceId.dispo = false;
  }
  return faceId.dispo;
}

/** Enregistre une clé d'accès sur ce téléphone (Face ID demandé une fois). */
async function activerFaceId(email, prenom) {
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: "La Meute", id: location.hostname },
      user: { id: octetsAleatoires(16), name: email, displayName: prenom || email },
      challenge: octetsAleatoires(32),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
      timeout: 60_000,
      attestation: "none",
    },
  });
  localStorage.setItem("meute:faceid", JSON.stringify({ id: versB64u(cred.rawId), email: email.toLowerCase() }));
}

/** Demande Face ID. Renvoie true si c'est bien la personne. */
async function verifierFaceId() {
  const cle = cleFaceId();
  if (!cle) return false;
  const r = await navigator.credentials.get({
    publicKey: {
      challenge: octetsAleatoires(32),
      rpId: location.hostname,
      allowCredentials: [{ type: "public-key", id: depuisB64u(cle.id), transports: ["internal", "hybrid"] }],
      userVerification: "required",
      timeout: 60_000,
    },
  });
  return !!r && versB64u(r.rawId) === cle.id;
}

function messageErreurFaceId(e) {
  if (e?.name === "NotAllowedError") return "Face ID annulé ou pas reconnu. Réessaie.";
  if (e?.name === "InvalidStateError") return "Une clé existe déjà pour ce téléphone.";
  return "Face ID n'a pas marché : " + (e?.message ?? "erreur inconnue");
}

/** Au lancement : premier réglage, ou déverrouillage. Ne rend la main qu'une fois déverrouillé. */
async function faceIdAuLancement() {
  if (!prefs.faceid || !(await faceIdDispo())) return;
  const { data } = await sb.auth.getSession();
  const email = data.session?.user?.email?.toLowerCase();
  if (!email) return;
  const cle = cleFaceId();
  if (!cle || cle.email !== email) return; // pas encore activé ici : on le propose une fois dans l'app
  await new Promise((ok) => verrouiller(ok));
}

function verrouiller(quandOuvert) {
  if (faceId.verrouille || !prefs.faceid || !cleFaceId()) return quandOuvert?.();
  faceId.verrouille = true;
  const v = $("#verrou");
  $("#verrou-titre").textContent = "App verrouillée";
  $("#verrou-texte").textContent = "Déverrouille avec Face ID pour continuer.";
  $("#verrou-bouton").textContent = "Déverrouiller avec Face ID";
  $("#verrou-autre").textContent = "Utiliser mon mot de passe";
  $("#verrou-erreur").hidden = true;
  v.hidden = false;
  document.body.style.overflow = "hidden";
  const ouvrir = () => {
    faceId.verrouille = false;
    faceId.cacheLe = 0;
    v.classList.add("sort");
    setTimeout(() => {
      v.hidden = true;
      v.classList.remove("sort");
      document.body.style.overflow = "";
    }, 220);
    quandOuvert?.();
  };
  const essayer = async (auto = false) => {
    $("#verrou-erreur").hidden = true;
    try {
      if (await verifierFaceId()) ouvrir();
    } catch (e) {
      // Essai automatique refusé (l'iPhone veut parfois un geste) : on attend simplement le bouton
      if (auto) return;
      $("#verrou-erreur").textContent = messageErreurFaceId(e);
      $("#verrou-erreur").hidden = false;
    }
  };
  $("#verrou-bouton").onclick = (e) => occupe(e.currentTarget, () => essayer());
  $("#verrou-autre").onclick = async () => {
    // Retour à l'écran de connexion : le mot de passe déverrouille aussi
    faceId.verrouille = false;
    v.hidden = true;
    document.body.style.overflow = "";
    await sb.auth.signOut();
    montrer("ecran-connexion");
  };
  // Face ID se lance tout seul ; si l'iPhone attend un geste, le bouton est là
  setTimeout(() => essayer(true), 350);
}

/** Proposé une fois dans l'app (activé d'office) : il faut un geste pour créer la clé. */
async function proposerFaceId() {
  if (!prefs.faceid || !(await faceIdDispo()) || !etat.moi) return;
  const cle = cleFaceId();
  if (cle && cle.email === etat.moi.email.toLowerCase()) return;
  if (sessionStorage.getItem("meute:faceid-plus-tard")) return;
  const v = $("#verrou");
  $("#verrou-titre").textContent = "Active Face ID";
  $("#verrou-texte").textContent = "L'app te demandera ton visage à chaque ouverture et quand tu reviens après 5 min. Personne d'autre ne pourra l'ouvrir sur ce téléphone.";
  $("#verrou-bouton").textContent = "Activer Face ID";
  $("#verrou-autre").textContent = "Plus tard";
  $("#verrou-erreur").hidden = true;
  v.hidden = false;
  $("#verrou-bouton").onclick = (e) => occupe(e.currentTarget, async () => {
    try {
      await activerFaceId(etat.moi.email, etat.moi.prenom);
      v.hidden = true;
      toast("Face ID activé ✅");
      majFaceIdReglage();
    } catch (x) {
      $("#verrou-erreur").textContent = messageErreurFaceId(x);
      $("#verrou-erreur").hidden = false;
    }
  });
  $("#verrou-autre").onclick = () => {
    sessionStorage.setItem("meute:faceid-plus-tard", "1");
    v.hidden = true;
    toast("Tu peux l'activer dans Moi › Sécurité.");
  };
}

async function majFaceIdReglage() {
  const dispo = await faceIdDispo();
  const cle = cleFaceId();
  const actif = dispo && prefs.faceid && cle && cle.email === etat.moi?.email?.toLowerCase();
  const box = $("#faceid-actif");
  box.checked = !!actif;
  box.disabled = !dispo;
  $("#faceid-info").hidden = dispo;
  $("#faceid-info").textContent = "Face ID n'est pas disponible ici (ouvre l'app depuis l'écran d'accueil de l'iPhone).";
}
$("#faceid-actif").onchange = async (e) => {
  const box = e.target;
  if (!box.checked) {
    prefs.faceid = false;
    enregistrerPrefs();
    localStorage.removeItem("meute:faceid");
    toast("Face ID désactivé");
    return;
  }
  prefs.faceid = true;
  enregistrerPrefs();
  try {
    const cle = cleFaceId();
    if (!cle || cle.email !== etat.moi.email.toLowerCase()) await activerFaceId(etat.moi.email, etat.moi.prenom);
    toast("Face ID activé ✅");
  } catch (x) {
    box.checked = false;
    prefs.faceid = false;
    enregistrerPrefs();
    toast(messageErreurFaceId(x), true);
  }
};

// =====================================================================
// GARDER UNE IDÉE → liste « Idées à tourner · resto »
// =====================================================================
async function garderIdee(slug, texte, lien = null, bouton = null) {
  if (!listesEtat.charge) await chargerListes();
  const titre = `Idées à tourner · ${nomCourt(slug)}`;
  try {
    let l = listesEtat.listes.find((x) => x.titre === titre && !x.privee);
    if (!l) {
      const { data, error } = await sb.from("app_listes").insert({ titre, emoji: "💡", privee: false }).select().single();
      if (error) throw error;
      l = data;
      listesEtat.listes.push(l);
    }
    const { data: t, error } = await sb.from("app_taches").insert({ liste_id: l.id, texte: Array.from(texte).slice(0, 300).join(""), lien }).select().single();
    if (error) throw error;
    listesEtat.taches.push(t);
    dessinerListes();
    if (bouton) {
      bouton.textContent = "✓ Gardée";
      bouton.disabled = true;
    }
    toast(`⭐ Gardée dans « ${titre} »`);
  } catch (e) {
    toast(e.message ?? String(e), true);
  }
}

// =====================================================================
// STATS · AVIS GOOGLE
// =====================================================================
const MARQUES = { "chien-fou": "Le Chien Fou", "chien-jaune": "Le Chien Jaune", "chat-vert": "Le Chat Vert", barback: "Barback" };
const etoilesTexte = (n) => (n == null ? "—" : n.toFixed(1).replace(".", ","));
function resumeAvis(avis) {
  const notes = avis.filter((a) => a.stars);
  return {
    nb: avis.length,
    moyenne: notes.length ? notes.reduce((s, a) => s + a.stars, 0) / notes.length : null,
    repartition: [1, 2, 3, 4, 5].map((n) => notes.filter((a) => a.stars === n).length),
  };
}

async function afficherAvisStats() {
  const slug = etat.compteStats;
  const zone = $("#zone-avis-stats");
  const marque = MARQUES[slug];
  if (!marque) return (zone.innerHTML = "");
  const jours = periode;
  const demande = `${slug}:${jours}`;
  zone.dataset.demande = demande;
  zone.innerHTML = `<div class="carte">${attente("Je compte les avis…")}</div>`;
  const fin = new Date();
  const debut = new Date(fin.getTime() - jours * 864e5);
  const avant = new Date(debut.getTime() - jours * 864e5);
  const [{ data: avis }, { data: lieux }] = await Promise.all([
    sb.from("avis_google").select("review_id,restaurant,stars,created,comment").ilike("restaurant", `${marque}%`).gte("created", avant.toISOString()).order("created", { ascending: false }).limit(3000),
    sb.from("avis_google_lieux").select("*").ilike("restaurant", `${marque}%`),
  ]);
  if (zone.dataset.demande !== demande) return;
  const tous = avis ?? [];
  const periodeAvis = tous.filter((a) => new Date(a.created) >= debut);
  const r = resumeAvis(periodeAvis);
  const p = resumeAvis(tous.filter((a) => new Date(a.created) < debut));
  const restos = [...new Set([...(lieux ?? []).map((l) => l.restaurant), ...periodeAvis.map((a) => a.restaurant)])].sort();
  const max = Math.max(1, ...r.repartition);
  const evolNote = r.moyenne != null && p.moyenne != null ? r.moyenne - p.moyenne : null;
  zone.innerHTML = `
    <div class="carte avis-stats">
      <div class="as-haut">
        <div class="as-note"><b>${etoilesTexte(r.moyenne)}</b><span>★</span></div>
        <div class="as-infos">
          <div><b>${r.nb}</b> avis sur ${jours} jours ${evolution(r.nb, p.nb)}</div>
          <div class="meta">Note moyenne de la période${evolNote != null && Math.abs(evolNote) >= 0.05 ? ` · <span class="evol ${evolNote > 0 ? "hausse" : "baisse"}">${evolNote > 0 ? "▲" : "▼"} ${Math.abs(evolNote).toFixed(1).replace(".", ",")}</span>` : ""}</div>
        </div>
      </div>
      ${r.nb ? `<div class="as-barres">${[5, 4, 3, 2, 1].map((n) => `
        <div class="as-barre"><span>${n}★</span><i><b style="width:${(r.repartition[n - 1] / max) * 100}%" class="n${n}"></b></i><em>${r.repartition[n - 1]}</em></div>`).join("")}</div>` : `<p class="sous">Aucun avis sur cette période.</p>`}
      ${restos.length ? `<div class="as-lieux">${restos.map((nom) => {
        const l = (lieux ?? []).find((x) => x.restaurant === nom);
        const rr = resumeAvis(periodeAvis.filter((a) => a.restaurant === nom));
        return `<div class="as-lieu"><span>${esc(nom.replace(marque, "").trim() || nom)}</span>
          <span class="meta">${rr.nb} avis${rr.moyenne != null ? ` · ${etoilesTexte(rr.moyenne)}★` : ""}</span>
          ${l?.note_moyenne ? `<span class="as-google" title="Note Google globale">${etoilesTexte(Number(l.note_moyenne))}★ <small>${Number(l.nb_avis ?? 0).toLocaleString("fr-FR")}</small></span>` : ""}</div>`;
      }).join("")}</div>` : ""}
      ${(lieux ?? []).length ? "" : `<p class="aide" style="margin-top:10px">Les notes Google globales et tous les avis positifs arrivent avec le relevé quotidien des avis (à 10 h).</p>`}
    </div>
    <div class="carte" id="as-themes">${periodeAvis.some((a) => (a.comment ?? "").length > 15) ? attente("Je lis les avis pour voir ce qui revient…") : `<p class="sous">Pas assez d'avis avec du texte sur cette période pour voir ce qui revient.</p>`}</div>`;
  if (!periodeAvis.some((a) => (a.comment ?? "").length > 15)) return;
  try {
    const t = await instaApi("avis_themes", { restos, debut: debut.toISOString(), fin: fin.toISOString() });
    if (zone.dataset.demande !== demande) return;
    $("#as-themes").innerHTML = `
      <h3 class="titre-carte">Ce qui revient dans les avis</h3>
      ${t.critiques?.length ? `<div class="titre-section">À améliorer</div>${t.critiques.map((x) => `
        <div class="theme critique"><div><b>${esc(x.sujet)}</b>${x.exemple ? `<small>« ${esc(x.exemple)} »</small>` : ""}</div><span>${x.nb}</span></div>`).join("")}` : ""}
      ${t.forts?.length ? `<div class="titre-section">Points forts</div>${t.forts.map((x) => `
        <div class="theme fort"><div><b>${esc(x.sujet)}</b></div><span>${x.nb}</span></div>`).join("")}` : ""}
      ${!t.critiques?.length && !t.forts?.length ? `<p class="sous">Rien de marquant pour l'instant.</p>` : ""}`;
  } catch (e) {
    if (zone.dataset.demande === demande) $("#as-themes").innerHTML = `<p class="erreur">${esc(e.message)}</p>`;
  }
}

// =====================================================================
// RAPPORT (période au choix, lien + PDF)
// =====================================================================
const isoJour = (d) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
function presetsRapport() {
  const auj = new Date();
  const y = auj.getFullYear(), m = auj.getMonth();
  return {
    mois: [new Date(y, m, 1), auj],
    "mois-dernier": [new Date(y, m - 1, 1), new Date(y, m, 0)],
    "3-mois": [new Date(y, m - 2, 1), auj],
    "30-jours": [new Date(auj.getTime() - 29 * 864e5), auj],
  };
}

async function ouvrirRapport() {
  etat.feuille = { type: "rapport" };
  const p = presetsRapport();
  const c = ouvrirFeuille(`
    <h2>Rapport</h2>
    <p class="sous" style="margin-top:0">Avis Google et Insta sur la période de ton choix, à partager par lien ou en PDF.</p>
    <div class="champ-label">Période</div>
    <div class="puces petites" id="r-presets">
      <button class="puce actif" data-p="mois">Ce mois-ci</button>
      <button class="puce" data-p="mois-dernier">Mois dernier</button>
      <button class="puce" data-p="30-jours">30 derniers jours</button>
      <button class="puce" data-p="3-mois">3 derniers mois</button>
    </div>
    <div class="rangee dates-precises">
      <label>Du<input type="date" id="r-debut" value="${isoJour(p.mois[0])}"></label>
      <label>Au<input type="date" id="r-fin" value="${isoJour(p.mois[1])}"></label>
    </div>
    <div class="champ-label">Restos</div>
    <div class="puces" id="r-marques">${Object.entries(MARQUES).map(([s, n]) => `<button class="puce actif" data-s="${s}">${PASTILLE[s] ?? "•"} ${esc(n.replace(/^Le /, ""))}</button>`).join("")}</div>
    <div class="actions"><button class="bouton plein-large" id="r-creer">Créer le rapport</button></div>
    <p class="aide" style="text-align:center">Compte 1 à 2 minutes : je récupère tous les chiffres.</p>
    <div id="r-anciens"></div>`);
  for (const b of $$("#r-presets .puce", c)) {
    b.onclick = () => {
      $$("#r-presets .puce", c).forEach((x) => x.classList.toggle("actif", x === b));
      const [d, f] = presetsRapport()[b.dataset.p];
      $("#r-debut", c).value = isoJour(d);
      $("#r-fin", c).value = isoJour(f);
    };
  }
  for (const i of $$("#r-debut, #r-fin", c)) i.oninput = () => $$("#r-presets .puce", c).forEach((x) => x.classList.remove("actif"));
  for (const b of $$("#r-marques .puce", c)) b.onclick = () => b.classList.toggle("actif");
  $("#r-creer", c).onclick = (e) => occupe(e.currentTarget, async () => {
    const marques = $$("#r-marques .puce.actif", c).map((b) => b.dataset.s);
    if (!marques.length) return toast("Choisis au moins un resto.", true);
    try {
      const r = await instaApi("rapport_creer", { debut: $("#r-debut", c).value, fin: $("#r-fin", c).value, marques });
      fermerFeuille();
      location.href = `rapport.html?id=${r.id}&app=1`;
    } catch (x) {
      toast(x.message, true);
    }
  });
  const { data } = await sb.from("app_rapports").select("id,titre,created_at,cree_par").order("created_at", { ascending: false }).limit(5);
  if (data?.length && $("#r-anciens", c)) {
    $("#r-anciens", c).innerHTML = `<div class="titre-section">Derniers rapports</div><div class="groupe">${data.map((r) => `
      <a class="ligne-outil" href="rapport.html?id=${r.id}&app=1"><span class="lo-texte"><b>${esc(r.titre ?? "Rapport")}</b><small>par ${esc(r.cree_par ?? "?")} · ${dateCourte(r.created_at)}</small></span>
      <svg class="chevron" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>`).join("")}</div>`;
  }
}
$("#ouvrir-rapport").onclick = ouvrirRapport;
