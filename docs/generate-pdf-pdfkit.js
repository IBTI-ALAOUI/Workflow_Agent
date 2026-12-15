/**
 * Génère documentation.pdf via PDFKit (sans navigateur)
 * Convertit le Markdown en PDF structuré avec couverture, titres, tables, code.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

// ─── Config ──────────────────────────────────────────────────────────────────

const MD_PATH = path.join(__dirname, 'documentation.md');
const PDF_PATH = path.join(__dirname, 'documentation.pdf');

// Palette
const COLORS = {
    cover_bg: '#1e1b4b',
    cover_text: '#ffffff',
    h1: '#1e1b4b',
    h1_line: '#4338ca',
    h2: '#312e81',
    h2_line: '#c7d2fe',
    h3: '#4338ca',
    h4: '#6d28d9',
    body: '#1a1a2e',
    code_bg: '#0f172a',
    code_text: '#e2e8f0',
    code_inline: '#f1f5f9',
    table_head: '#312e81',
    table_head_t: '#ffffff',
    table_even: '#f8fafc',
    table_border: '#e2e8f0',
    hr: '#e0e7ff',
    link: '#4338ca',
    muted: '#64748b',
    page_num: '#9ca3af',
};

// Marges page A4
const MARGIN = { top: 55, bottom: 55, left: 55, right: 55 };
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const CONTENT_W = PAGE_W - MARGIN.left - MARGIN.right;

// ─── Parser Markdown → tokens ────────────────────────────────────────────────

function parseMd(md) {
    const lines = md.split('\n');
    const tokens = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];

        // Heading
        const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
        if (hMatch) {
            tokens.push({ type: 'heading', level: hMatch[1].length, text: hMatch[2].replace(/`([^`]+)`/g, '$1') });
            i++; continue;
        }

        // HR
        if (/^---+$/.test(line.trim())) {
            tokens.push({ type: 'hr' });
            i++; continue;
        }

        // Code block
        if (line.startsWith('```')) {
            const lang = line.slice(3).trim();
            const codeLines = [];
            i++;
            while (i < lines.length && !lines[i].startsWith('```')) {
                codeLines.push(lines[i]);
                i++;
            }
            i++; // skip closing ```
            tokens.push({ type: 'code', lang, text: codeLines.join('\n') });
            continue;
        }

        // Table
        if (line.startsWith('|')) {
            const tableLines = [];
            while (i < lines.length && lines[i].startsWith('|')) {
                tableLines.push(lines[i]);
                i++;
            }
            // Parse rows, skip separator row (---|---)
            const rows = tableLines
                .filter(l => !l.match(/^\|[\s\-|:]+\|$/))
                .map(l => l.replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
            if (rows.length > 0) {
                tokens.push({ type: 'table', rows });
            }
            continue;
        }

        // List item
        if (/^[-*]\s+/.test(line)) {
            const items = [];
            while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
                items.push(lines[i].replace(/^[-*]\s+/, '').replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1'));
                i++;
            }
            tokens.push({ type: 'list', items });
            continue;
        }

        // Numbered list
        if (/^\d+\.\s+/.test(line)) {
            const items = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
                items.push(lines[i].replace(/^\d+\.\s+/, '').replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1'));
                i++;
            }
            tokens.push({ type: 'olist', items });
            continue;
        }

        // Empty line
        if (line.trim() === '') {
            i++; continue;
        }

        // Paragraph
        tokens.push({
            type: 'paragraph',
            text: line
                .replace(/\*\*([^*]+)\*\*/g, '$1')
                .replace(/`([^`]+)`/g, '$1')
                .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        });
        i++;
    }

    return tokens;
}

// ─── Générateur PDF ──────────────────────────────────────────────────────────

async function generate() {
    console.log('📄 Lecture de documentation.md...');
    const md = fs.readFileSync(MD_PATH, 'utf-8');
    // Supprimer la 1ère ligne H1 (on a une cover page)
    const mdNoTitle = md.replace(/^# .+\n/, '');
    const tokens = parseMd(mdNoTitle);

    const doc = new PDFDocument({
        size: 'A4',
        margins: MARGIN,
        autoFirstPage: false,
        info: {
            Title: 'Workflow Agent — Documentation Technique',
            Author: 'Équipe Workflow Agent',
            Subject: 'Documentation complète v1.0',
            Keywords: 'workflow, automation, gmail, sheets, fastify, react',
        },
    });

    const stream = fs.createWriteStream(PDF_PATH);
    doc.pipe(stream);

    let pageNum = 0;

    // ── Pied de page ──────────────────────────────────────────────────────────
    function addFooter() {
        const savedY = doc.y;
        doc.save();
        doc.fontSize(8).fillColor(COLORS.page_num);
        doc.text(
            'Workflow Agent — Documentation Technique',
            MARGIN.left, PAGE_H - 35,
            { width: CONTENT_W - 60, align: 'left' }
        );
        doc.text(
            `Page ${pageNum}`,
            MARGIN.left, PAGE_H - 35,
            { width: CONTENT_W, align: 'right' }
        );
        doc.restore();
        doc.y = savedY;
    }

    // ── Nouvelle page ─────────────────────────────────────────────────────────
    function newPage(skipFooter = false) {
        pageNum++;
        doc.addPage();
        if (!skipFooter) addFooter();
        doc.y = MARGIN.top;
    }

    // ── Vérifier espace restant ───────────────────────────────────────────────
    function ensureSpace(needed) {
        if (doc.y + needed > PAGE_H - MARGIN.bottom - 30) {
            newPage();
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // PAGE DE COUVERTURE
    // ═══════════════════════════════════════════════════════════════════════════
    pageNum++;
    doc.addPage();

    // Fond coloré
    doc.rect(0, 0, PAGE_W, PAGE_H).fill(COLORS.cover_bg);

    // Décor géométrique
    doc.save();
    doc.opacity(0.08);
    doc.circle(PAGE_W - 80, 80, 160).fill('#ffffff');
    doc.circle(80, PAGE_H - 80, 120).fill('#ffffff');
    doc.circle(PAGE_W / 2, PAGE_H / 2, 300).stroke('#ffffff');
    doc.restore();

    // Logo / icône
    doc.save();
    doc.roundedRect(PAGE_W / 2 - 40, 180, 80, 80, 16)
        .fillAndStroke('rgba(255,255,255,0.15)', 'rgba(255,255,255,0.3)');
    doc.fontSize(36).fillColor('#ffffff').text('⚡', PAGE_W / 2 - 20, 198);
    doc.restore();

    // Titre principal
    doc.fontSize(36)
        .fillColor('#ffffff')
        .font('Helvetica-Bold')
        .text('Workflow Agent', MARGIN.left, 290, { width: CONTENT_W, align: 'center' });

    doc.moveDown(0.4);
    doc.fontSize(14)
        .fillColor('rgba(200,200,255,0.9)')
        .font('Helvetica')
        .text('Documentation Technique Complète', MARGIN.left, doc.y, { width: CONTENT_W, align: 'center' });

    // Ligne décorative
    doc.moveDown(1.5);
    const lineY = doc.y;
    doc.moveTo(PAGE_W / 2 - 60, lineY)
        .lineTo(PAGE_W / 2 + 60, lineY)
        .strokeColor('rgba(255,255,255,0.3)')
        .lineWidth(1)
        .stroke();

    // Badges technos
    doc.moveDown(1.2);
    const techs = ['React 18 + Vite', 'Fastify 4', 'TypeScript', 'Prisma + PostgreSQL', 'Gmail API', 'Google Sheets API', 'OAuth 2.0', 'Vitest'];
    let bx = MARGIN.left + 10;
    let by = doc.y;
    doc.fontSize(8).fillColor('rgba(200,200,255,0.85)').font('Helvetica');
    techs.forEach((t, idx) => {
        const tw = doc.widthOfString(t) + 16;
        if (bx + tw > PAGE_W - MARGIN.right) { bx = MARGIN.left + 10; by += 22; }
        doc.roundedRect(bx, by, tw, 18, 9)
            .fillAndStroke('rgba(255,255,255,0.1)', 'rgba(255,255,255,0.25)');
        doc.fillColor('rgba(220,220,255,0.9)').text(t, bx + 8, by + 5);
        bx += tw + 6;
    });

    // Métadonnées
    doc.fontSize(10).fillColor('rgba(180,180,220,0.8)').font('Helvetica');
    doc.text('Version 1.0  ·  Octobre 2026  ·  Scénario prioritaire : Gmail → LLM → Google Sheets',
        MARGIN.left, PAGE_H - 90, { width: CONTENT_W, align: 'center' });

    // ═══════════════════════════════════════════════════════════════════════════
    // TABLE DES MATIÈRES
    // ═══════════════════════════════════════════════════════════════════════════
    newPage();

    doc.font('Helvetica-Bold').fontSize(20).fillColor(COLORS.h1);
    doc.text('Table des matières', MARGIN.left, doc.y);
    doc.moveDown(0.3);
    doc.moveTo(MARGIN.left, doc.y).lineTo(MARGIN.left + CONTENT_W, doc.y)
        .strokeColor(COLORS.h1_line).lineWidth(2).stroke();
    doc.moveDown(0.8);

    const toc = [
        [1, 'Présentation du projet'],
        [2, 'Architecture globale'],
        [3, 'Structure des répertoires'],
        [4, 'Paquet Shared'],
        [5, 'Backend Fastify'],
        [6, "Moteur d'exécution"],
        [7, 'Frontend React'],
        [8, 'Base de données Prisma'],
        [9, 'Intégrations Google (Gmail + Sheets)'],
        [10, 'Sécurité et chiffrement'],
        [11, 'Configuration et déploiement'],
        [12, 'Tests'],
        [13, 'Scénario prioritaire : Gmail → LLM → Sheets'],
        [14, 'API Reference'],
        [15, 'Dépannage'],
    ];

    toc.forEach(([num, title]) => {
        doc.font('Helvetica').fontSize(10.5).fillColor(COLORS.body);
        const label = `${num}. ${title}`;
        const dots = '.'.repeat(Math.max(2, Math.floor((CONTENT_W - doc.widthOfString(label) - 30) / doc.widthOfString('.'))));
        doc.text(label + ' ' + dots, MARGIN.left, doc.y, { continued: false });
        doc.moveDown(0.35);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // CONTENU
    // ═══════════════════════════════════════════════════════════════════════════
    newPage();

    for (const token of tokens) {
        switch (token.type) {

            case 'heading': {
                const { level, text } = token;
                if (level === 1) {
                    ensureSpace(50);
                    doc.moveDown(0.5);
                    doc.font('Helvetica-Bold').fontSize(18).fillColor(COLORS.h1);
                    doc.text(text, MARGIN.left, doc.y);
                    doc.moveDown(0.2);
                    doc.moveTo(MARGIN.left, doc.y).lineTo(MARGIN.left + CONTENT_W, doc.y)
                        .strokeColor(COLORS.h1_line).lineWidth(2.5).stroke();
                    doc.moveDown(0.6);
                } else if (level === 2) {
                    ensureSpace(40);
                    doc.moveDown(0.4);
                    doc.font('Helvetica-Bold').fontSize(13).fillColor(COLORS.h2);
                    doc.text(text, MARGIN.left, doc.y);
                    doc.moveDown(0.15);
                    doc.moveTo(MARGIN.left, doc.y).lineTo(MARGIN.left + CONTENT_W, doc.y)
                        .strokeColor(COLORS.h2_line).lineWidth(1).stroke();
                    doc.moveDown(0.5);
                } else if (level === 3) {
                    ensureSpace(30);
                    doc.moveDown(0.3);
                    doc.font('Helvetica-Bold').fontSize(11).fillColor(COLORS.h3);
                    doc.text(text, MARGIN.left, doc.y);
                    doc.moveDown(0.4);
                } else {
                    ensureSpace(25);
                    doc.moveDown(0.2);
                    doc.font('Helvetica-Bold').fontSize(10).fillColor(COLORS.h4);
                    doc.text(text, MARGIN.left, doc.y);
                    doc.moveDown(0.3);
                }
                break;
            }

            case 'paragraph': {
                ensureSpace(20);
                doc.font('Helvetica').fontSize(10).fillColor(COLORS.body);
                doc.text(token.text, MARGIN.left, doc.y, { width: CONTENT_W });
                doc.moveDown(0.4);
                break;
            }

            case 'hr': {
                doc.moveDown(0.3);
                doc.moveTo(MARGIN.left, doc.y).lineTo(MARGIN.left + CONTENT_W, doc.y)
                    .strokeColor(COLORS.hr).lineWidth(1).stroke();
                doc.moveDown(0.5);
                break;
            }

            case 'list': {
                for (const item of token.items) {
                    ensureSpace(16);
                    doc.font('Helvetica').fontSize(10).fillColor(COLORS.body);
                    // Bullet
                    doc.circle(MARGIN.left + 5, doc.y + 5, 2.5).fill(COLORS.h3);
                    doc.text(item, MARGIN.left + 15, doc.y, { width: CONTENT_W - 15 });
                    doc.moveDown(0.25);
                }
                doc.moveDown(0.2);
                break;
            }

            case 'olist': {
                token.items.forEach((item, idx) => {
                    ensureSpace(16);
                    doc.font('Helvetica').fontSize(10).fillColor(COLORS.body);
                    doc.text(`${idx + 1}.`, MARGIN.left, doc.y, { width: 20, continued: false });
                    const savedY = doc.y - doc.currentLineHeight();
                    doc.text(item, MARGIN.left + 22, savedY, { width: CONTENT_W - 22 });
                    doc.moveDown(0.25);
                });
                doc.moveDown(0.2);
                break;
            }

            case 'code': {
                const lines = token.text.split('\n');
                const lineH = 12;
                const blockH = Math.min(lines.length * lineH + 20, 200);
                ensureSpace(blockH + 10);

                // Fond
                doc.roundedRect(MARGIN.left, doc.y, CONTENT_W, blockH + 4, 4)
                    .fill(COLORS.code_bg);
                // Barre gauche colorée
                doc.rect(MARGIN.left, doc.y, 4, blockH + 4).fill(COLORS.h1_line);

                let cy = doc.y + 10;
                doc.font('Courier').fontSize(7.5).fillColor(COLORS.code_text);
                for (let li = 0; li < lines.length; li++) {
                    if (cy + lineH > doc.y + blockH) {
                        // Tronquer si trop long
                        doc.text('...', MARGIN.left + 14, cy, { width: CONTENT_W - 20 });
                        break;
                    }
                    const text = lines[li].length > 120 ? lines[li].slice(0, 120) + '…' : lines[li];
                    doc.text(text, MARGIN.left + 14, cy, { width: CONTENT_W - 20, lineBreak: false });
                    cy += lineH;
                }

                doc.y += blockH + 16;
                doc.moveDown(0.3);
                break;
            }

            case 'table': {
                const { rows } = token;
                if (!rows.length) break;

                const cols = rows[0].length;
                const colW = CONTENT_W / cols;
                const rowH = 20;
                const tableH = rows.length * rowH + 4;

                ensureSpace(tableH + 10);

                let ty = doc.y;

                rows.forEach((row, ri) => {
                    // Fond
                    if (ri === 0) {
                        doc.rect(MARGIN.left, ty, CONTENT_W, rowH).fill(COLORS.table_head);
                    } else {
                        const bg = ri % 2 === 0 ? COLORS.table_even : '#ffffff';
                        doc.rect(MARGIN.left, ty, CONTENT_W, rowH).fill(bg);
                        // Bordure bas
                        doc.moveTo(MARGIN.left, ty + rowH).lineTo(MARGIN.left + CONTENT_W, ty + rowH)
                            .strokeColor(COLORS.table_border).lineWidth(0.5).stroke();
                    }

                    // Cellules
                    row.forEach((cell, ci) => {
                        const cx = MARGIN.left + ci * colW + 6;
                        doc.font(ri === 0 ? 'Helvetica-Bold' : 'Helvetica')
                            .fontSize(8.5)
                            .fillColor(ri === 0 ? COLORS.table_head_t : COLORS.body);
                        const clean = cell.replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1');
                        doc.text(clean, cx, ty + 6, { width: colW - 10, lineBreak: false });
                    });

                    ty += rowH;
                });

                doc.y = ty + 8;
                doc.moveDown(0.3);
                break;
            }
        }

        // Vérifier si on déborde
        if (doc.y > PAGE_H - MARGIN.bottom - 30) {
            newPage();
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // FIN DU DOCUMENT
    // ═══════════════════════════════════════════════════════════════════════════
    newPage(true);
    // Page finale : back cover
    doc.rect(0, 0, PAGE_W, PAGE_H).fill(COLORS.cover_bg);
    doc.save().opacity(0.06).circle(PAGE_W - 60, 60, 140).fill('#fff').restore();
    doc.save().opacity(0.06).circle(60, PAGE_H - 60, 100).fill('#fff').restore();

    doc.font('Helvetica-Bold').fontSize(24).fillColor('#ffffff');
    doc.text('Workflow Agent', MARGIN.left, PAGE_H / 2 - 40, { width: CONTENT_W, align: 'center' });
    doc.font('Helvetica').fontSize(11).fillColor('rgba(200,200,255,0.7)');
    doc.text('Documentation Technique v1.0 — Octobre 2026', MARGIN.left, PAGE_H / 2 + 2, { width: CONTENT_W, align: 'center' });
    doc.moveDown(1.5);
    doc.fontSize(9).fillColor('rgba(180,180,220,0.6)');
    doc.text('Gmail · Google Sheets · OAuth 2.0 · Fastify · React Flow · TypeScript · Prisma', MARGIN.left, doc.y, { width: CONTENT_W, align: 'center' });

    doc.end();

    await new Promise((resolve, reject) => {
        stream.on('finish', resolve);
        stream.on('error', reject);
    });

    console.log('✅ PDF généré avec succès :', PDF_PATH);
    const stats = fs.statSync(PDF_PATH);
    console.log(`   Taille : ${(stats.size / 1024).toFixed(1)} KB`);
}

generate().catch(err => {
    console.error('❌ Erreur :', err.message);
    process.exit(1);
});
