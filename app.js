(function () {
  "use strict";

  const CFG = window.CONFIG || {};
  const isi = document.getElementById("isi");
  const kotakCari = document.getElementById("cari");
  const zoom = document.getElementById("zoom");
  const zoomGambar = document.getElementById("zoomGambar");
  const GAMBAR = /\.(png|jpe?g|webp|gif|svg)$/i;
  const urutAlami = (a, b) => a.localeCompare(b, "id", { numeric: true });

  let daftarApp = [];
  let semuaRating = {};
  let kategoriAktif = "Semua";

  /* ---------- alat bantu ---------- */

  // Semua teks dari file .txt masuk lewat textContent, jadi aman dari HTML liar.
  function el(tag, attrs, ...anak) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") node.className = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    node.append(...anak.filter((a) => a !== null && a !== undefined && a !== false));
    return node;
  }

  function simpan(kunci, nilai) {
    try { localStorage.setItem(kunci, JSON.stringify(nilai)); } catch (e) {}
  }
  function ambil(kunci, cadangan) {
    try { return JSON.parse(localStorage.getItem(kunci)) ?? cadangan; } catch (e) { return cadangan; }
  }

  function ukuran(byte) {
    if (!byte) return "-";
    if (byte < 1048576) return Math.ceil(byte / 1024) + " KB";
    return (byte / 1048576).toFixed(1).replace(".", ",") + " MB";
  }

  /* ---------- sumber data: GitHub ---------- */

  function sumberGitHub() {
    let { owner, repo } = CFG;
    const branch = CFG.branch || "main";

    if ((!owner || !repo) && location.hostname.endsWith(".github.io")) {
      owner = owner || location.hostname.split(".")[0];
      repo = repo || location.pathname.split("/").filter(Boolean)[0] || location.hostname;
    }

    const jalur = (p) => p.split("/").map(encodeURIComponent).join("/");

    return {
      async pohon() {
        if (!owner || !repo) throw new Error("Isi owner dan repo di config.js dulu.");
        const kunci = `pohon:${owner}/${repo}/${branch}`;
        const lama = ambil(kunci, null);
        if (lama && Date.now() - lama.waktu < 5 * 60 * 1000) return lama.data;

        const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`);
        if (!res.ok) {
          if (lama) return lama.data;
          if (res.status === 403 || res.status === 429) throw new Error("Batas akses GitHub tercapai. Coba lagi satu jam lagi.");
          if (res.status === 404) throw new Error("Repo tidak ditemukan. Cek config.js, dan pastikan repo-nya publik.");
          throw new Error("GitHub membalas " + res.status + ".");
        }
        const data = (await res.json()).tree;
        simpan(kunci, { waktu: Date.now(), data });
        return data;
      },
      alamat: (p) => `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${jalur(p)}`,
      async teks(p) {
        const res = await fetch(this.alamat(p), { cache: "no-cache" });
        return res.ok ? res.text() : "";
      }
    };
  }

  const sumber = sumberGitHub();

  /* ---------- membaca info.txt ---------- */

  function bacaInfo(teks) {
    const info = {};
    let blok = null;
    for (const baris of teks.replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n")) {
      const judul = baris.match(/^\s*(deskripsi|baru)\s*:\s*(.*)$/i);
      if (judul) {
        blok = judul[1].toLowerCase();
        info[blok] = judul[2];
        continue;
      }
      if (blok) { info[blok] += "\n" + baris; continue; }
      const pasang = baris.match(/^\s*([a-z]+)\s*:\s*(.*)$/i);
      if (pasang) info[pasang[1].toLowerCase()] = pasang[2].trim();
    }
    for (const k of ["deskripsi", "baru"]) if (info[k]) info[k] = info[k].trim();
    return info;
  }

  async function muatAplikasi() {
    const folder = new Map();
    for (const item of await sumber.pohon()) {
      if (item.type !== "blob") continue;
      const bagian = item.path.split("/");
      // hanya file di dalam App/<nama app>/...
      if (bagian[0].toLowerCase() !== "app" || bagian.length < 3) continue;
      const nama = bagian[1];
      if (nama.startsWith(".")) continue;
      if (!folder.has(nama)) folder.set(nama, []);
      folder.get(nama).push(item);
    }

    const hasil = await Promise.all([...folder].map(async ([nama, file]) => {
      file.sort((a, b) => urutAlami(a.path, b.path));
      const apk = file.filter((f) => /\.apk$/i.test(f.path)).pop();
      const txt = file.find((f) => /\/info\.txt$/i.test(f.path)) || file.find((f) => /\.txt$/i.test(f.path));
      const info = txt ? bacaInfo(await sumber.teks(txt.path).catch(() => "")) : {};
      const tautan = /^https:\/\//i.test(info.link || "") ? info.link : "";
      if (!apk && !tautan) return null;

      const gambar = file.filter((f) => GAMBAR.test(f.path));
      const ikon = gambar.find((f) => /\/icon\.[a-z]+$/i.test(f.path));

      const ss = gambar.filter((f) => /\/ss\d*\.[a-z]+$/i.test(f.path));
      const alamatIkon = ikon ? sumber.alamat(ikon.path) : "";

      return {
        id: nama,
        nama: info.nama || nama,
        info,
        ikon: alamatIkon,
        foto: (ss.length ? ss : gambar.filter((f) => f !== ikon)).map((f) => sumber.alamat(f.path)),
        unduh: tautan || sumber.alamat(apk.path),
        byte: tautan ? 0 : apk.size
      };
    }));

    return hasil.filter(Boolean).sort((a, b) =>
      (b.info.update || "").localeCompare(a.info.update || "") || urutAlami(a.nama, b.nama));
  }

  /* ---------- rating ---------- */

  const dasarRating = (CFG.ratingUrl || "").replace(/\/+$/, "");
  const kunciApp = (id) => id.replace(/[.#$\[\]\/]/g, "_");

  let pengunjung = ambil("pengunjung", null);
  if (!pengunjung) {
    pengunjung = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    simpan("pengunjung", pengunjung);
  }

  async function muatRating() {
    if (!dasarRating) {
      const lokal = ambil("ratingLokal", {});
      return Object.fromEntries(Object.entries(lokal).map(([k, v]) => [k, { [pengunjung]: v }]));
    }
    try {
      const res = await fetch(dasarRating + "/ratings.json");
      return res.ok ? (await res.json()) || {} : {};
    } catch (e) { return {}; }
  }

  async function kirimRating(app, nilai) {
    const k = kunciApp(app.id);
    if (dasarRating) {
      const res = await fetch(`${dasarRating}/ratings/${encodeURIComponent(k)}/${pengunjung}.json`, {
        method: "PUT",
        body: JSON.stringify(nilai)
      });
      if (!res.ok) throw new Error("gagal");
    } else {
      simpan("ratingLokal", { ...ambil("ratingLokal", {}), [k]: nilai });
    }
    semuaRating[k] = { ...semuaRating[k], [pengunjung]: nilai };
  }

  function hitung(id) {
    const nilai = Object.values(semuaRating[kunciApp(id)] || {}).filter((n) => n >= 1 && n <= 5);
    const rata = nilai.length ? nilai.reduce((a, b) => a + b, 0) / nilai.length : 0;
    return { jumlah: nilai.length, rata, teks: rata ? rata.toFixed(1).replace(".", ",") : "-", nilai };
  }

  /* ---------- ulasan anonim ---------- */

  async function muatUlasan(app) {
    const k = kunciApp(app.id);
    let data = {};
    if (dasarRating) {
      try {
        const res = await fetch(`${dasarRating}/comments/${encodeURIComponent(k)}.json?orderBy=%22%24key%22&limitToLast=50`);
        data = res.ok ? (await res.json()) || {} : {};
      } catch (e) {}
    } else data = ambil("ulasanLokal", {})[k] || {};
    return Object.values(data).filter((u) => u && typeof u.teks === "string").sort((a, b) => b.waktu - a.waktu);
  }

  async function kirimUlasan(app, teks, bintang) {
    const k = kunciApp(app.id);
    const u = { teks, bintang, waktu: Date.now() };
    if (dasarRating) {
      const res = await fetch(`${dasarRating}/comments/${encodeURIComponent(k)}.json`, { method: "POST", body: JSON.stringify(u) });
      if (!res.ok) throw new Error("gagal");
    } else {
      const semua = ambil("ulasanLokal", {});
      semua[k] = { ...(semua[k] || {}), ["u" + u.waktu]: u };
      simpan("ulasanLokal", semua);
    }
    simpan("ulasanTerakhir", u.waktu);
  }

  /* ---------- tampilan ---------- */

  function ikonApp(app) {
    const kotak = el("span", { class: "ikon", "aria-hidden": "true" });
    const huruf = app.nama.charAt(0).toUpperCase();
    if (!app.ikon) { kotak.textContent = huruf; return kotak; }
    const img = el("img", { src: app.ikon, alt: "" });
    img.addEventListener("error", () => { kotak.textContent = huruf; });
    kotak.append(img);
    return kotak;
  }

  const alamatApp = (app) => "#app=" + encodeURIComponent(app.id);
  const ringkasan = (app) => (app.info.deskripsi || "").split("\n")[0];

  function tombolUnduh(app, teks) {
    return el("a", { class: "unduh", href: app.unduh, download: "" }, teks);
  }

  function tile(app) {
    const r = hitung(app.id);
    return el("a", { class: "tile", href: alamatApp(app) },
      ikonApp(app),
      el("span", { class: "baris-nama" }, app.nama),
      el("span", { class: "meta" }, r.jumlah ? `${r.teks} ★` : (app.info.kategori || "")));
  }

  function kartu(app) {
    const r = hitung(app.id);
    return el("li", { class: "item" }, el("a", { class: "baris", href: alamatApp(app) },
      ikonApp(app),
      el("span", { class: "baris-teks" },
        el("span", { class: "baris-nama" }, app.nama),
        el("span", { class: "meta" }, [app.info.kategori, app.byte ? ukuran(app.byte) : ""].filter(Boolean).join(" · ")),
        el("span", { class: "meta" }, r.jumlah ? el("b", {}, `${r.teks} ★`) : "Belum ada rating"))),
      el("a", { class: "mini", href: app.unduh, download: "" }, "Unduh"));
  }

  function banner(app) {
    const r = hitung(app.id);
    return el("a", { class: "banner", href: alamatApp(app) },
      app.foto.length ? el("img", { src: app.foto[0], alt: "", loading: "lazy" }) : null,
      el("div", { class: "banner-teks" },
        ikonApp(app),
        el("div", {},
          el("b", {}, app.nama),
          el("span", {}, [app.info.kategori, r.jumlah ? `${r.teks} ★` : ""].filter(Boolean).join(" · ")))));
  }

  const judulSek = (teks) => el("h2", { class: "sek" }, teks, el("span", {}, "→"));

  function tampilDaftar() {
    const cari = kotakCari.value.trim().toLowerCase();
    const kategori = ["Semua", ...new Set(daftarApp.map((a) => a.info.kategori).filter(Boolean))];
    const cocok = daftarApp.filter((a) =>
      (kategoriAktif === "Semua" || a.info.kategori === kategoriAktif) &&
      (a.nama + " " + (a.info.deskripsi || "")).toLowerCase().includes(cari));
    const polos = !cari && kategoriAktif === "Semua";

    const saring = el("div", { class: "saring" }, ...kategori.map((k) =>
      el("button", {
        type: "button",
        "aria-pressed": String(k === kategoriAktif),
        onclick: () => { kategoriAktif = k; tampilDaftar(); }
      }, k)));

    const kosong = daftarApp.length
      ? "Tidak ada aplikasi yang cocok."
      : "Belum ada aplikasi. Buat folder di dalam folder App, isi dengan file .apk.";

    isi.replaceChildren(...[
      saring,
      polos && daftarApp.length ? el("div", { class: "baris-banner" }, ...daftarApp.slice(0, 3).map(banner)) : null,
      polos && daftarApp.length > 1 ? el("section", {}, judulSek("Baru diperbarui"),
        el("div", { class: "baris-tile" }, ...daftarApp.slice(0, 8).map(tile))) : null,
      judulSek(cari || kategoriAktif !== "Semua" ? `${cocok.length} hasil` : "Semua aplikasi"),
      cocok.length
        ? el("ul", { class: "daftar" }, ...cocok.map(kartu))
        : el("p", { class: "status" }, kosong)
    ].filter(Boolean));
  }

  async function bagikan(app, tombol) {
    const data = { title: app.nama, url: location.href };
    try {
      if (navigator.share) return await navigator.share(data);
      await navigator.clipboard.writeText(data.url);
      tombol.textContent = "Link disalin";
    } catch (e) {
      if (e.name !== "AbortError") tombol.textContent = "Salin link dari address bar";
    }
  }

  function bagianRating(app) {
    const wadah = el("section", {});

    function gambar(pesan) {
      const r = hitung(app.id);
      const punyaku = (semuaRating[kunciApp(app.id)] || {})[pengunjung] || 0;

      const sebaran = el("div", { class: "sebaran" }, ...[5, 4, 3, 2, 1].map((n) => {
        const porsi = r.jumlah ? r.nilai.filter((v) => v === n).length / r.jumlah * 100 : 0;
        const isiBar = el("span", {});
        isiBar.style.width = porsi + "%";
        return el("div", {}, String(n), el("i", {}, isiBar));
      }));

      const bintang = [1, 2, 3, 4, 5].map((n) => el("button", {
        type: "button",
        class: n <= punyaku ? "isi" : "",
        "aria-label": `Beri ${n} bintang`,
        onclick: async () => {
          try {
            await kirimRating(app, n);
            gambar("Rating kamu tersimpan.");
          } catch (e) {
            gambar("Rating gagal dikirim. Cek koneksi lalu coba lagi.");
          }
        }
      }, "★"));

      const bawaan = dasarRating
        ? "Ketuk bintang untuk menilai."
        : "Ketuk bintang untuk menilai. Untuk sekarang hanya tersimpan di perangkat ini.";

      wadah.replaceChildren(
        el("h2", {}, "Rating"),
        el("div", { class: "ringkas" },
          el("div", { class: "angka" }, r.teks, el("small", {}, r.jumlah + " penilaian")),
          sebaran),
        el("div", { class: "beri" }, ...bintang, el("output", {}, pesan || bawaan)));
    }

    gambar();
    return wadah;
  }

  function bagianUlasan(app) {
    const daftar = el("div", { class: "ulasan" }, el("p", { class: "catatan" }, "Memuat ulasan..."));
    const bawaan = dasarRating
      ? "Nama tidak ditampilkan. Bintang yang sudah kamu beri ikut terlampir."
      : "Nama tidak ditampilkan. Untuk sekarang hanya tersimpan di perangkat ini.";
    const pesan = el("output", { class: "catatan" }, bawaan);
    const kotak = el("textarea", { class: "kotak-ulasan", maxlength: "500", rows: "3", placeholder: "Tulis ulasan, anonim" });

    function gambar(list) {
      daftar.replaceChildren(...(list.length ? list.map((u) =>
        el("div", { class: "ulasan-item" },
          el("span", { class: "avatar" }, "A"),
          el("div", {},
            el("b", {}, "Anonim"),
            el("span", { class: "meta" }, (u.bintang ? "★".repeat(u.bintang) + " · " : "") +
              new Date(u.waktu).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })),
            el("p", { class: "paragraf" }, u.teks)))) : [el("p", { class: "catatan" }, "Belum ada ulasan.")]));
    }

    const kirim = el("button", { type: "button", class: "kirim", onclick: async () => {
      const teks = kotak.value.trim();
      if (teks.length < 3) { pesan.textContent = "Tulis minimal 3 huruf."; return; }
      if (Date.now() - ambil("ulasanTerakhir", 0) < 30000) { pesan.textContent = "Tunggu sebentar sebelum kirim lagi."; return; }
      kirim.disabled = true;
      try {
        await kirimUlasan(app, teks, (semuaRating[kunciApp(app.id)] || {})[pengunjung] || 0);
        kotak.value = "";
        pesan.textContent = "Ulasan terkirim.";
        gambar(await muatUlasan(app));
      } catch (e) { pesan.textContent = "Gagal mengirim. Cek koneksi lalu coba lagi."; }
      kirim.disabled = false;
    } }, "Kirim ulasan");

    muatUlasan(app).then(gambar);
    return el("section", {}, el("h2", {}, "Ulasan"), kotak, el("div", { class: "aksi-ulasan" }, kirim), pesan, daftar);
  }

  function tampilDetail(app) {
    const r = hitung(app.id);
    const i = app.info;
    const fakta = [
      [r.jumlah ? r.teks + " ★" : "-", r.jumlah ? r.jumlah + " ulasan" : "Rating"],
      [ukuran(app.byte), "Ukuran"],
      [i.versi || "-", "Versi"],
      [i.minimal ? i.minimal + "+" : "-", "Android"]
    ];

    const galeri = app.foto.length
      ? el("div", { class: "galeri" }, ...app.foto.map((src, n) =>
          el("button", {
            type: "button",
            "aria-label": `Perbesar screenshot ${n + 1}`,
            onclick: () => { zoomGambar.src = src; zoom.showModal(); }
          }, el("img", { src, alt: `Screenshot ${n + 1} ${app.nama}`, loading: "lazy" }))))
      : null;

    const bagian = (judul, teks) =>
      teks ? el("section", {}, el("h2", { class: "sek" }, judul, el("span", {}, "→")), el("p", { class: "paragraf" }, teks)) : null;

    const baru = i.baru
      ? (i.versi ? `Versi ${i.versi}${i.update ? " · " + i.update : ""}\n` : "") + i.baru : "";

    const baris = [["Versi", i.versi], ["Diperbarui", i.update], ["Kategori", i.kategori],
      ["Butuh Android", i.minimal && i.minimal + " ke atas"], ["Ukuran", app.byte && ukuran(app.byte)],
      ["Pengembang", "Gx Dikzz"]].filter((x) => x[1]);

    isi.replaceChildren(...[
      el("a", { class: "kembali", href: "#" }, "← Semua aplikasi"),
      el("div", { class: "kepala-app" },
        ikonApp(app),
        el("div", {},
          el("h1", {}, app.nama),
          el("span", { class: "dev" }, "Gx Dikzz"),
          i.kategori ? el("span", { class: "meta" }, i.kategori) : null)),
      el("dl", { class: "fakta" }, ...fakta.map(([nilai, label]) =>
        el("div", {}, el("dt", {}, nilai), el("dd", {}, label)))),
      el("div", { class: "aksi penuh" },
        tombolUnduh(app, "Unduh APK"),
        el("button", { type: "button", class: "bagikan", onclick: (e) => bagikan(app, e.currentTarget) }, "Bagikan")),
      /^https:\/\//i.test(i.playstore || "")
        ? el("a", { class: "playstore", href: i.playstore, target: "_blank", rel: "noopener" }, "Instal di PlayStore") : null,
      el("p", { class: "catatan" }, "Setelah terunduh, buka filenya. Kalau Android menolak, izinkan pemasangan dari browser kamu."),
      galeri,
      bagian("Tentang aplikasi", i.deskripsi),
      bagian("Yang baru", baru),
      bagianRating(app),
      bagianUlasan(app),
      el("section", {}, el("h2", {}, "Info aplikasi"),
        el("div", { class: "info-app" }, ...baris.map(([k, v]) => el("div", {}, el("span", {}, k), el("b", {}, v)))))
    ].filter(Boolean));
  }

  function arahkan() {
    if (zoom.open) zoom.close();
    const cocok = location.hash.match(/^#app=(.+)$/);
    let id = "";
    try { id = cocok ? decodeURIComponent(cocok[1]) : ""; } catch (e) {}
    const app = daftarApp.find((a) => a.id === id);
    document.title = app ? `${app.nama} | Gx Dikzz App` : "Gx Dikzz App";
    if (app) tampilDetail(app); else tampilDaftar();
    window.scrollTo(0, 0);
  }

  /* ---------- mulai ---------- */

  const ikonToko = document.getElementById("ikonToko");
  const logo = new Image();
  logo.alt = "";
  logo.onload = () => ikonToko.replaceChildren(logo);
  logo.src = "Assets/icon.png";

  kotakCari.addEventListener("input", () => {
    if (location.hash.startsWith("#app=")) location.hash = "";
    tampilDaftar();
  });
  zoom.addEventListener("click", (e) => { if (e.target === zoom) zoom.close(); });
  window.addEventListener("hashchange", arahkan);

  Promise.all([muatAplikasi(), muatRating()])
    .then(([app, rating]) => {
      daftarApp = app;
      semuaRating = rating;
      arahkan();
    })
    .catch((e) => {
      isi.replaceChildren(el("p", { class: "status" }, "Daftar aplikasi gagal dimuat. " + e.message));
    });
})();
