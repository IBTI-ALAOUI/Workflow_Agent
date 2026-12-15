/**
 * Génère documentation.pdf depuis documentation.md
 * Utilise marked (Markdown → HTML) + puppeteer (HTML → PDF)
 * 
 * Usage : node generate-pdf.js
 */
const fs   = require('fs');
const path = require('path');

async function main() {
    // ── Charger le Markdown ──────────────────────────────────────────────────
    const mdPath  = path.join(__dirname, 'documentation.md');
    const pdfPath = path.join(__dirname, 'documentation.pdf');
    const mdContent = fs.readFileSync(mdPath, 'utf-8');

    // ── Essayer marked (si disponible) ───────────────────────────────────────
    let htmlBody = '';
    try {
        const { marked } = require('marked');
        // Config marked pour les tables et code blocks
        marked.setOptions({ gfm: true, breaks: false });
        htmlBody = marked.parse(mdContent);
        console.log('✓ Markdown converti avec marked');
    } catch {
        // Fallback : conversion basique
        console.log('⚠ marked non disponible, conversion basique');
        htmlBody = mdContent
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/^# (.+)$/gm, '<h1>$1</h1>')
            .replace(/^## (.+)$/gm, '<h2>$1</h2>')
            .replace(/^### (.+)$/gm, '<h3>$1</h3>')
            .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/```[\w]*\n([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
            .replace(/^\| (.+) \|$/gm, (m) => '<tr>' + m.slice(2,-2).split(' | ').map(c=>`<td>${c}</td>`).join('') + '</tr>')
            .replace(/^---$/gm, '<hr>')
            .replace(/^- (.+)$/gm, '<li>$1</li>')
            .replace(/\n\n/g, '</p><p>')
            .replace(/^(?!<[hpltri])(.+)$/gm, '<p>$1</p>');
    }

    // ── Template HTML complet ────────────────────────────────────────────────
    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Documentation — Workflow Agent</title>
<style>
  /* ── Reset ── */
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  /* ── Page ── */
  @page {
    size: A4;
    margin: 20mm 18mm 20mm 18mm;
    @top-center { content: "Workflow Agent — Documentation Technique"; font-size: 9pt; color: #888; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); font-size: 9pt; color: #888; }
  }

  body {
    font-family: 'Segoe UI', Arial, sans-serif;
    font-size: 10.5pt;
    line-height: 1.65;
    color: #1a1a2e;
    background: #fff;
  }

  /* ── Cover page ── */
  .cover {
    page-break-after: always;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 240mm;
    text-align: center;
    background: linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%);
    color: white;
    border-radius: 8px;
    padding: 40px;
  }
  .cover h1 {
    font-size: 32pt;
    font-weight: 800;
    letter-spacing: -1px;
    margin-bottom: 12px;
    border: none;
    color: white;
  }
  .cover .subtitle {
    font-size: 14pt;
    opacity: 0.85;
    margin-bottom: 40px;
  }
  .cover .meta {
    font-size: 10pt;
    opacity: 0.7;
    line-height: 2;
  }
  .cover .badge {
    display: inline-block;
    background: rgba(255,255,255,0.15);
    border: 1px solid rgba(255,255,255,0.3);
    border-radius: 20px;
    padding: 6px 18px;
    margin: 6px;
    font-size: 9pt;
    backdrop-filter: blur(4px);
  }

  /* ── Titres ── */
  h1 { font-size: 22pt; color: #1e1b4b; border-bottom: 3px solid #4338ca; padding-bottom: 8px; margin: 28px 0 14px; page-break-after: avoid; }
  h2 { font-size: 15pt; color: #312e81; border-bottom: 1px solid #c7d2fe; padding-bottom: 4px; margin: 22px 0 10px; page-break-after: avoid; }
  h3 { font-size: 12pt; color: #4338ca; margin: 16px 0 8px; page-break-after: avoid; }
  h4 { font-size: 11pt; color: #6d28d9; margin: 12px 0 6px; page-break-after: avoid; }

  /* ── Paragraphes ── */
  p { margin: 0 0 10px; }

  /* ── Listes ── */
  ul, ol { margin: 8px 0 12px 22px; }
  li { margin: 3px 0; }

  /* ── Code ── */
  code {
    font-family: 'Consolas', 'Courier New', monospace;
    font-size: 8.5pt;
    background: #f1f5f9;
    color: #0f172a;
    padding: 1px 5px;
    border-radius: 3px;
    border: 1px solid #e2e8f0;
  }
  pre {
    background: #0f172a;
    color: #e2e8f0;
    padding: 14px 16px;
    border-radius: 6px;
    overflow-x: auto;
    margin: 12px 0;
    page-break-inside: avoid;
    border-left: 4px solid #4338ca;
  }
  pre code {
    background: none;
    border: none;
    padding: 0;
    color: #e2e8f0;
    font-size: 8pt;
    line-height: 1.5;
  }

  /* ── Tables ── */
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 12px 0;
    font-size: 9.5pt;
    page-break-inside: avoid;
  }
  thead tr { background: #312e81; color: white; }
  th { padding: 8px 10px; text-align: left; font-weight: 600; }
  td { padding: 7px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tr:nth-child(even) td { background: #f8fafc; }
  tr:hover td { background: #eef2ff; }

  /* ── Blockquotes / callouts ── */
  blockquote {
    border-left: 4px solid #818cf8;
    background: #eef2ff;
    padding: 10px 16px;
    margin: 12px 0;
    border-radius: 0 6px 6px 0;
    color: #312e81;
    font-style: italic;
  }

  /* ── HR ── */
  hr { border: none; border-top: 2px solid #e0e7ff; margin: 24px 0; }

  /* ── Liens ── */
  a { color: #4338ca; text-decoration: none; }

  /* ── TOC ── */
  .toc { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px 24px; margin: 20px 0 30px; page-break-inside: avoid; }
  .toc h2 { border: none; margin-top: 0; color: #312e81; font-size: 13pt; }
  .toc ol { margin-left: 18px; }
  .toc li { margin: 5px 0; }
  .toc a { color: #4338ca; }

  /* ── Page break helpers ── */
  .page-break { page-break-before: always; }

  /* ── Section numbers ── */
  .section { page-break-inside: avoid; }

  /* ── Info boxes ── */
  .info-box {
    background: #eff6ff;
    border: 1px solid #bfdbfe;
    border-radius: 6px;
    padding: 12px 16px;
    margin: 12px 0;
    page-break-inside: avoid;
  }
  .warning-box {
    background: #fffbeb;
    border: 1px solid #fde68a;
    border-radius: 6px;
    padding: 12px 16px;
    margin: 12px 0;
  }
  strong { color: #1e1b4b; }
</style>
</head>
<body>

<!-- ═══════════════ PAGE DE COUVERTURE ═══════════════ -->
<div class="cover">
  <h1>Workflow Agent</h1>
  <div class="subtitle">Documentation Technique Complète</div>
  <div style="margin: 20px 0;">
    <span class="badge">React 18 + Vite</span>
    <span class="badge">Fastify 4</span>
    <span class="badge">TypeScript</span>
    <span class="badge">Prisma + PostgreSQL</span>
    <span class="badge">Gmail API</span>
    <span class="badge">Google Sheets API</span>
    <span class="badge">OAuth 2.0</span>
  </div>
  <div class="meta">
    <div><strong style="color:white;">Version</strong> 1.0</div>
    <div><strong style="color:white;">Date</strong> Octobre 2026</div>
    <div><strong style="color:white;">Scénario prioritaire</strong> Gmail → LLM → Google Sheets</div>
  </div>
</div>

<!-- ═══════════════ CONTENU ═══════════════ -->
${htmlBody}

</body>
</html>`;

    // ── Sauvegarder le HTML intermédiaire ────────────────────────────────────
    const htmlPath = path.join(__dirname, 'documentation.html');
    fs.writeFileSync(htmlPath, html, 'utf-8');
    console.log('✓ HTML généré :', htmlPath);

    // ── Convertir en PDF avec puppeteer ─────────────────────────────────────
    try {
        const puppeteer = require('puppeteer');
        console.log('⏳ Lancement de Chromium via puppeteer...');

        const browser = await puppeteer.launch({
            headless: 'new',
            args: ['--no-sandbox', '--disable-setuid-sandbox'],
        });
        const page = await browser.newPage();
        await page.goto('file:///' + htmlPath.replace(/\\/g, '/'), { waitUntil: 'networkidle0' });

        await page.pdf({
            path: pdfPath,
            format: 'A4',
            printBackground: true,
            margin: { top: '18mm', right: '15mm', bottom: '18mm', left: '15mm' },
            displayHeaderFooter: true,
            headerTemplate: `<div style="font-size:8px;color:#888;width:100%;text-align:center;padding:0 15mm;">Workflow Agent — Documentation Technique</div>`,
            footerTemplate: `<div style="font-size:8px;color:#888;width:100%;text-align:right;padding:0 15mm;">Page <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
        });

        await browser.close();
        console.log('✅ PDF généré avec succès :', pdfPath);

        // Nettoyage HTML temporaire
        fs.unlinkSync(htmlPath);
        console.log('🧹 HTML temporaire supprimé');

    } catch (err) {
        console.error('⚠ Puppeteer non disponible :', err.message);
        console.log('');
        console.log('Le fichier HTML a été généré :', htmlPath);
        console.log('Pour convertir en PDF manuellement :');
        console.log('  Option 1 : Ouvrez documentation.html dans Chrome → Imprimer → Enregistrer en PDF');
        console.log('  Option 2 : npm install puppeteer puis relancez ce script');
        console.log('  Option 3 : npm install -g markdown-pdf && markdown-pdf documentation.md');
    }
}

main().catch(err => {
    console.error('Erreur fatale :', err.message);
    process.exit(1);
});
