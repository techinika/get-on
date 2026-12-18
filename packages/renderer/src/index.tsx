import * as React from "react";
import {
  compileStyles,
  richTextToPlain,
  sanitizeHtml,
  themeGoogleFontsUrl,
  themeTokens,
  type Block,
  type ContentNode,
  type PageContentV5,
  type RichNode,
  type Theme,
} from "@get-on/blocks";
import {
  renderCardMeta,
  type ResolvedItem,
  type ResolvedMedia,
  type ResolvedTab,
} from "./card-meta";
import {
  BeforeAfterClient,
  ContactFormClient,
  ExpandableCardsClient,
  FaqAccordionClient,
  NewsletterClient,
  PricingToggleClient,
  ShowcaseClient,
  SubscribeFormClient,
  TabbedItemsClient,
} from "./interactive";

export const RENDERER_CSS_VERSION = 11;

const SHOWCASE_CSS = `.gs-sc-wrap{margin-top:24px;display:grid;gap:20px}.gs-sc-filters{display:flex;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--s-border);padding-bottom:12px}.gs-sc-filter-btn{padding:7px 14px;border:1px solid var(--s-border);border-radius:var(--s-btn-radius);background:var(--s-bg);color:var(--s-text);font:inherit;font-size:.86rem;font-weight:600;cursor:pointer;transition:background-color 140ms ease,color 140ms ease,border-color 140ms ease}.gs-sc-filter-btn:hover{border-color:var(--s-primary)}.gs-sc-filter-btn.is-active{background:var(--s-primary);border-color:var(--s-primary);color:var(--s-on-primary)}.gs-sc-container--cards-grid{display:grid;gap:22px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}.gs-sc-wrap[data-gs-cols="2"] .gs-sc-container--cards-grid,.gs-sc-wrap[data-gs-cols="2"] .gs-sc-container--overlay-gallery{grid-template-columns:repeat(2,minmax(0,1fr))}.gs-sc-wrap[data-gs-cols="3"] .gs-sc-container--cards-grid,.gs-sc-wrap[data-gs-cols="3"] .gs-sc-container--overlay-gallery{grid-template-columns:repeat(3,minmax(0,1fr))}.gs-sc-wrap[data-gs-cols="4"] .gs-sc-container--cards-grid,.gs-sc-wrap[data-gs-cols="4"] .gs-sc-container--overlay-gallery{grid-template-columns:repeat(4,minmax(0,1fr))}.gs-sc-container--bento{display:grid;gap:20px;grid-template-columns:repeat(3,minmax(0,1fr))}.gs-sc-bento-lead{grid-column:span 2;background:var(--s-soft)}.gs-sc-bento-lead .gs-sc-media{aspect-ratio:16/9}.gs-sc-container--masonry{columns:3 260px;column-gap:20px}.gs-sc-masonry-card{break-inside:avoid;margin-bottom:20px}.gs-sc-masonry-card--0 .gs-sc-media{aspect-ratio:4/3}.gs-sc-masonry-card--1 .gs-sc-media{aspect-ratio:3/4}.gs-sc-masonry-card--2 .gs-sc-media{aspect-ratio:1/1}.gs-sc-card{background:var(--s-bg);border:1px solid var(--s-border);border-radius:var(--s-radius);overflow:hidden;display:flex;flex-direction:column;transition:border-color 150ms ease,box-shadow 150ms ease}.gs-sc-card:hover,.gs-sc-logo-card:hover,.gs-sc-tier-card:hover{border-color:color-mix(in srgb,var(--s-primary) 40%,var(--s-border));box-shadow:0 12px 28px -18px color-mix(in srgb,var(--s-text) 24%,transparent)}.gs-sc-card[data-gs-highlighted="true"],.gs-sc-tier-card[data-gs-highlighted="true"]{border-color:var(--s-primary);background:var(--s-soft)}.gs-sc-media{width:100%;aspect-ratio:16/10;overflow:hidden;background:var(--s-soft);position:relative}.gs-sc-wrap[data-gs-aspect="square"] .gs-sc-media{aspect-ratio:1/1}.gs-sc-wrap[data-gs-aspect="portrait"] .gs-sc-media{aspect-ratio:4/5}.gs-sc-wrap[data-gs-aspect="wide"] .gs-sc-media{aspect-ratio:16/9}.gs-sc-img{width:100%;height:100%;object-fit:cover;display:block}.gs-sc-img--contain{object-fit:contain;padding:12px}.gs-sc-art{width:100%;height:100%;display:flex;flex-direction:column;justify-content:space-between;padding:16px;background:linear-gradient(145deg,color-mix(in srgb,var(--s-primary) 12%,var(--s-soft)),color-mix(in srgb,var(--s-accent) 18%,var(--s-bg)));color:var(--s-text)}.gs-sc-art[data-gs-tone-idx="1"]{background:linear-gradient(145deg,color-mix(in srgb,var(--s-accent) 18%,var(--s-soft)),var(--s-bg))}.gs-sc-art[data-gs-tone-idx="2"]{background:linear-gradient(155deg,var(--s-primary),color-mix(in srgb,var(--s-primary) 72%,var(--s-accent)));color:var(--s-on-primary)}.gs-sc-art[data-gs-tone-idx="3"]{background:linear-gradient(135deg,color-mix(in srgb,var(--s-text) 8%,var(--s-soft)),var(--s-soft))}.gs-sc-art-label{font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;opacity:.75}.gs-sc-art-mark{font-family:var(--s-font-heading);font-size:2rem;font-weight:700;letter-spacing:-0.03em;line-height:1}.gs-sc-card-body{padding:20px;display:flex;flex-direction:column;gap:8px;flex:1}.gs-sc-meta{margin:0;font-size:.74rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--s-accent)}.gs-sc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.gs-sc-head h3,.gs-sc-tier-top h3,.gs-sc-dir-title-wrap h3,.gs-sc-overlay-head h3{margin:0;font-size:1.12rem;line-height:1.25}.gs-sc-role{margin:3px 0 0;font-size:.86rem;color:var(--s-muted)}.gs-sc-price{font-weight:700;color:var(--s-primary);font-variant-numeric:tabular-nums;white-space:nowrap;font-size:.95rem}.gs-sc-copy{margin:0;color:var(--s-text);font-size:.94rem;line-height:1.55}.gs-sc-features{margin:4px 0 0;padding-left:18px;display:grid;gap:4px;font-size:.88rem;color:var(--s-muted)}.gs-sc-features--check{list-style:none;padding-left:0}.gs-sc-features--check li::before{content:"✓ ";color:var(--s-primary);font-weight:700}.gs-sc-actions{margin-top:auto;padding-top:10px;display:flex;flex-wrap:wrap;align-items:center;gap:12px}.gs-sc-link{font-weight:700;font-size:.9rem;color:var(--s-primary);text-decoration:underline;text-underline-offset:4px}.gs-sc-index{font-family:var(--s-font-body);font-size:.82rem;font-weight:700;color:var(--s-accent);font-variant-numeric:tabular-nums;min-width:2rem}.gs-sc-details-wrap{display:inline-flex;flex-direction:column;gap:6px;width:100%}.gs-sc-details-btn{align-self:flex-start;padding:5px 10px;border:1px solid var(--s-border);border-radius:var(--s-btn-radius);background:var(--s-soft);color:var(--s-text);font:inherit;font-size:.8rem;font-weight:600;cursor:pointer}.gs-sc-details-panel{margin:4px 0 0;padding:10px 12px;border-left:2px solid var(--s-primary);background:var(--s-soft);font-size:.88rem;color:var(--s-muted)}.gs-sc-container--editorial-list{display:grid;border-top:1px solid var(--s-border)}.gs-sc-list-row{display:grid;grid-template-columns:auto 132px 1fr;gap:20px;align-items:start;padding:22px 6px;border-bottom:1px solid var(--s-border)}.gs-sc-list-thumb{width:132px;aspect-ratio:4/3;border-radius:var(--s-radius);overflow:hidden;border:1px solid var(--s-border)}.gs-sc-list-main{display:grid;gap:6px}.gs-sc-inline-specs{margin:0;font-size:.84rem;color:var(--s-muted)}.gs-sc-directory{display:grid;border:1px solid var(--s-border);border-radius:var(--s-radius);overflow:hidden;background:var(--s-bg)}.gs-sc-dir-header{display:grid;grid-template-columns:2.2fr 1fr 1.1fr .9fr auto;gap:16px;padding:12px 18px;background:var(--s-soft);border-bottom:1px solid var(--s-border);font-size:.74rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--s-muted)}.gs-sc-dir-row{display:grid;grid-template-columns:2.2fr 1fr 1.1fr .9fr auto;gap:16px;align-items:center;padding:16px 18px;border-bottom:1px solid var(--s-border)}.gs-sc-dir-row:last-child{border-bottom:0}.gs-sc-dir-primary{display:flex;align-items:center;gap:14px;min-width:0}.gs-sc-dir-thumb{width:56px;height:56px;border-radius:var(--s-radius);border:1px solid var(--s-border);overflow:hidden;flex-shrink:0}.gs-sc-dir-thumb .gs-sc-art{padding:6px}.gs-sc-dir-thumb .gs-sc-art-label{display:none}.gs-sc-dir-thumb .gs-sc-art-mark{font-size:1.1rem}.gs-sc-dir-copy{margin:2px 0 0;font-size:.86rem;color:var(--s-muted)}.gs-sc-dir-cell{font-size:.9rem;color:var(--s-text)}.gs-sc-carousel-wrap{display:grid;gap:14px}.gs-sc-carousel-controls{display:flex;align-items:center;justify-content:space-between;gap:12px}.gs-sc-carousel-count{font-size:.86rem;font-weight:600;color:var(--s-muted)}.gs-sc-carousel-btns{display:flex;gap:8px}.gs-sc-arrow-btn{width:38px;height:38px;border:1px solid var(--s-border);border-radius:var(--s-btn-radius);background:var(--s-bg);color:var(--s-text);font:inherit;font-weight:700;cursor:pointer}.gs-sc-arrow-btn:hover{background:var(--s-soft);border-color:var(--s-primary)}.gs-sc-carousel-track{display:flex;gap:18px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:10px}.gs-sc-carousel-track>*{flex:0 0 320px;scroll-snap-align:start}.gs-sc-container--overlay-gallery{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}.gs-sc-overlay-card{position:relative;min-height:340px;border-radius:var(--s-radius);overflow:hidden;border:1px solid var(--s-border);display:flex;align-items:flex-end}.gs-sc-overlay-bg{position:absolute;inset:0;width:100%;height:100%}.gs-sc-overlay-scrim{position:relative;z-index:1;width:100%;padding:24px 20px 20px;background:linear-gradient(to top,rgba(12,14,18,.92) 0%,rgba(12,14,18,.68) 62%,transparent 100%);color:#fff;display:grid;gap:6px}.gs-sc-overlay-meta{margin:0;font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:rgba(255,255,255,.78)}.gs-sc-overlay-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px}.gs-sc-overlay-head h3{color:#fff}.gs-sc-overlay-price{font-weight:700;font-size:.9rem;color:#fff;white-space:nowrap}.gs-sc-overlay-copy{margin:0;font-size:.88rem;color:rgba(255,255,255,.88)}.gs-sc-overlay-action .gs-sc-link{color:#fff}.gs-sc-spotlight{display:grid;grid-template-columns:minmax(220px,.85fr) minmax(0,1.4fr);gap:24px;align-items:start}.gs-sc-spot-nav{display:grid;gap:8px}.gs-sc-spot-btn{display:flex;align-items:flex-start;gap:12px;width:100%;padding:14px 16px;text-align:left;border:1px solid var(--s-border);border-radius:var(--s-radius);background:var(--s-bg);color:var(--s-text);font:inherit;cursor:pointer;transition:border-color 140ms ease,background-color 140ms ease}.gs-sc-spot-btn.is-active{border-color:var(--s-primary);background:var(--s-soft)}.gs-sc-spot-btn-text{display:grid;gap:2px}.gs-sc-spot-btn-text small{color:var(--s-muted);font-size:.8rem}.gs-sc-spot-stage{border:1px solid var(--s-border);border-radius:var(--s-radius);overflow:hidden;background:var(--s-bg)}.gs-sc-spot-media{width:100%;aspect-ratio:16/9}.gs-sc-spot-body{padding:24px;display:grid;gap:10px}.gs-sc-spot-details{margin:0;padding:12px 14px;background:var(--s-soft);border-radius:var(--s-radius);font-size:.9rem;color:var(--s-muted)}.gs-sc-container--logo-wall{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(230px,1fr))}.gs-sc-logo-card{border:1px solid var(--s-border);border-radius:var(--s-radius);background:var(--s-bg);overflow:hidden;display:flex;flex-direction:column}.gs-sc-logo-frame{height:128px;border-bottom:1px solid var(--s-border);background:var(--s-soft)}.gs-sc-logo-body{padding:18px;display:grid;gap:6px;flex:1}.gs-sc-container--comparison-tiers{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));align-items:stretch}.gs-sc-tier-card{border:1px solid var(--s-border);border-radius:var(--s-radius);background:var(--s-bg);padding:24px;display:flex;flex-direction:column;gap:14px}.gs-sc-tier-price{margin:10px 0 4px;font-family:var(--s-font-heading);font-size:1.85rem;font-weight:700;color:var(--s-primary);font-variant-numeric:tabular-nums}.gs-sc-tier-foot{margin-top:auto;padding-top:12px;display:grid;gap:10px}.gs-sc-container--alternating-rows{display:grid;gap:32px}.gs-sc-alt-row{display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:center;padding:22px;border:1px solid var(--s-border);border-radius:var(--s-radius);background:var(--s-bg)}.gs-sc-alt-row[data-gs-reverse="true"] .gs-sc-alt-media{order:2}.gs-sc-alt-media{width:100%;aspect-ratio:4/3;border-radius:var(--s-radius);overflow:hidden}.gs-sc-alt-body{display:grid;gap:10px}.gs-sc-container--timeline-milestones{display:grid;gap:18px;position:relative;padding-left:28px;border-left:2px solid var(--s-border);margin-left:14px}.gs-sc-timeline-item{position:relative}.gs-sc-timeline-marker{position:absolute;left:-42px;top:16px;padding:3px 7px;border-radius:var(--s-btn-radius);background:var(--s-primary);color:var(--s-on-primary);font-size:.74rem;font-weight:700;font-variant-numeric:tabular-nums}.gs-sc-timeline-card{border:1px solid var(--s-border);border-radius:var(--s-radius);background:var(--s-bg);padding:20px;display:grid;gap:8px}@container site (max-width:740px){.gs-sc-wrap[data-gs-cols="2"] .gs-sc-container--cards-grid,.gs-sc-wrap[data-gs-cols="3"] .gs-sc-container--cards-grid,.gs-sc-wrap[data-gs-cols="4"] .gs-sc-container--cards-grid,.gs-sc-wrap[data-gs-cols="2"] .gs-sc-container--overlay-gallery,.gs-sc-wrap[data-gs-cols="3"] .gs-sc-container--overlay-gallery,.gs-sc-wrap[data-gs-cols="4"] .gs-sc-container--overlay-gallery,.gs-sc-container--bento,.gs-sc-spotlight,.gs-sc-alt-row{grid-template-columns:1fr}.gs-sc-bento-lead{grid-column:span 1}.gs-sc-alt-row[data-gs-reverse="true"] .gs-sc-alt-media{order:0}.gs-sc-list-row{grid-template-columns:1fr;gap:12px}.gs-sc-list-thumb{width:100%;max-width:240px}.gs-sc-dir-header{display:none}.gs-sc-dir-row{grid-template-columns:1fr;gap:8px}.gs-sc-dir-cell::before{content:attr(data-label) ": ";font-weight:700;color:var(--s-muted)}}`;

const SUBSCRIBE_CSS = `.gs-subscribe-shell{padding:32px;border-radius:var(--s-radius);border:1px solid var(--s-border);background:var(--s-bg);color:var(--s-text);display:grid;gap:20px}.gs-subscribe-shell[data-gs-design="soft"]{background:var(--s-soft)}.gs-subscribe-shell[data-gs-design="accent"]{background:var(--s-primary);border-color:var(--s-primary);color:var(--s-on-primary)}.gs-subscribe-shell[data-gs-design="accent"] h2,.gs-subscribe-shell[data-gs-design="accent"] p,.gs-subscribe-shell[data-gs-design="accent"] label,.gs-subscribe-shell[data-gs-design="accent"] .gs-form-status{color:var(--s-on-primary)}.gs-subscribe-shell[data-gs-design="accent"] .gs-badge{background:color-mix(in srgb,var(--s-bg) 18%,transparent);color:var(--s-on-primary)}.gs-subscribe-shell[data-gs-design="accent"] .gs-input{background:var(--s-bg);color:var(--s-text);border-color:transparent}.gs-subscribe-shell[data-gs-design="accent"] .gs-btn{background:var(--s-accent);color:var(--s-text)}.gs-subscribe-shell[data-gs-design="outline"]{background:var(--s-bg);border:2px solid var(--s-primary)}.gs-subscribe-shell[data-gs-design="dark"]{background:var(--s-text);border-color:color-mix(in srgb,var(--s-bg) 18%,transparent);color:var(--s-bg)}.gs-subscribe-shell[data-gs-design="dark"] h2,.gs-subscribe-shell[data-gs-design="dark"] p,.gs-subscribe-shell[data-gs-design="dark"] label,.gs-subscribe-shell[data-gs-design="dark"] .gs-form-status{color:var(--s-bg)}.gs-subscribe-shell[data-gs-design="dark"] .gs-badge{background:color-mix(in srgb,var(--s-bg) 16%,transparent);color:var(--s-bg)}.gs-subscribe-shell[data-gs-design="dark"] .gs-input{background:color-mix(in srgb,var(--s-bg) 95%,transparent);color:var(--s-text);border-color:transparent}.gs-subscribe-shell[data-gs-design="dark"] .gs-btn{background:var(--s-accent);color:var(--s-text)}.gs-subscribe-copy h2{margin-bottom:8px}.gs-subscribe-copy p{margin:0}.gs-subscribe-form{display:grid;gap:10px}.gs-subscribe-fields{display:grid;gap:12px}.gs-subscribe-shell[data-gs-layout="inline-bar"] .gs-subscribe-fields,.gs-subscribe-shell[data-gs-layout="minimal-strip"] .gs-subscribe-fields{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}.gs-subscribe-shell[data-gs-layout="inline-bar"] .gs-field,.gs-subscribe-shell[data-gs-layout="minimal-strip"] .gs-field{flex:1 1 190px}.gs-subscribe-shell[data-gs-layout="split-card"]{grid-template-columns:1.05fr .95fr;align-items:center;gap:28px}.gs-subscribe-shell[data-gs-layout="centered-banner"]{text-align:center}.gs-subscribe-shell[data-gs-layout="centered-banner"] .gs-subscribe-copy{max-width:60ch;margin-inline:auto}.gs-subscribe-shell[data-gs-layout="centered-banner"] .gs-subscribe-fields{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-end;max-width:660px;margin-inline:auto}.gs-subscribe-shell[data-gs-layout="centered-banner"] .gs-field{flex:1 1 190px}.gs-subscribe-shell[data-gs-layout="minimal-strip"]{background:transparent;border:0;border-top:1px solid var(--s-border);border-bottom:1px solid var(--s-border);border-radius:0;padding:24px 0}@container site (max-width:740px){.gs-subscribe-shell[data-gs-layout="split-card"]{grid-template-columns:1fr}}`;

const BASE_CSS = `.gs-root{container-type:inline-size;container-name:site;background:var(--s-bg);color:var(--s-text);font-family:var(--s-font-body);line-height:1.62;-webkit-font-smoothing:antialiased;min-height:100%;position:relative}.gs-root *,.gs-root *::before,.gs-root *::after{box-sizing:border-box}.gs-container{width:100%;max-width:1120px;margin-inline:auto;padding-inline:24px;position:relative}.gs-header{border-bottom:1px solid var(--s-border);background:var(--s-bg);padding-block:16px;position:sticky;top:0;z-index:20}.gs-header-inner{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.gs-header[data-gs-header="centered"] .gs-header-inner{flex-direction:column;justify-content:center;text-align:center}.gs-header[data-gs-header="overlay"]{background:color-mix(in srgb,var(--s-bg) 82%,transparent);backdrop-filter:blur(10px);border-bottom-color:color-mix(in srgb,var(--s-border) 60%,transparent)}.gs-header[data-gs-header="minimal"]{border-bottom:1px solid color-mix(in srgb,var(--s-border) 55%,transparent);padding-block:12px}.gs-header[data-gs-header="minimal"] .gs-nav a{font-size:.82rem;text-transform:uppercase;letter-spacing:.08em}.gs-header[data-gs-header="split"] .gs-nav{margin-left:auto;background:var(--s-soft);padding:6px 14px;border-radius:var(--s-btn-radius)}.gs-header-utility{font-size:.85rem;font-weight:600;color:var(--s-muted);text-decoration:none;white-space:nowrap;font-variant-numeric:tabular-nums}.gs-header-utility:hover{color:var(--s-accent)}.gs-brand{font-family:var(--s-font-heading);font-weight:700;font-size:1.25rem;letter-spacing:-0.015em;color:var(--s-text);text-decoration:none;display:inline-flex;flex-direction:column;gap:2px}.gs-nav{display:flex;flex-wrap:wrap;gap:18px;align-items:center}.gs-nav a{color:var(--s-text);text-decoration:none;font-weight:500;font-size:.95rem;transition:color 150ms ease,border-color 150ms ease}.gs-nav a:hover{color:var(--s-accent)}.gs-nav-toggle{display:none;background:transparent;border:1px solid var(--s-border);color:var(--s-text);border-radius:var(--s-radius);padding:6px 12px;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}.gs-section{padding-block:var(--s-section-pad);position:relative}.gs-section--soft{background:var(--s-soft)}.gs-section[data-gs-tone="accent"]{background:var(--s-primary);color:var(--s-on-primary)}.gs-section[data-gs-tone="accent"] h2,.gs-section[data-gs-tone="accent"] h3,.gs-section[data-gs-tone="accent"] p{color:var(--s-on-primary)}.gs-section[data-gs-tone="accent"] .gs-btn{background:var(--s-bg);color:var(--s-text)}.gs-root[data-gs-rhythm="even"] .gs-section{background:var(--s-bg)}.gs-root[data-gs-rhythm="even"] .gs-section--soft{background:var(--s-soft)}.gs-root[data-gs-rhythm="alternate"] .gs-section:nth-of-type(even){background:var(--s-soft)}.gs-root[data-gs-rhythm="tinted"] .gs-section:nth-of-type(odd){background:color-mix(in srgb,var(--s-soft) 62%,var(--s-bg))}.gs-root[data-gs-rhythm="tinted"] .gs-section--soft{background:var(--s-soft)}.gs-root[data-gs-rhythm="bold"] .gs-section[data-gs-block="cta"],.gs-root[data-gs-rhythm="bold"] .gs-section[data-gs-block="stats"]{background:var(--s-primary);color:var(--s-on-primary)}.gs-root[data-gs-rhythm="bold"] .gs-section[data-gs-block="cta"] h2,.gs-root[data-gs-rhythm="bold"] .gs-section[data-gs-block="stats"] h2,.gs-root[data-gs-rhythm="bold"] .gs-section[data-gs-block="stats"] .gs-stat-val{color:var(--s-on-primary)}.gs-root[data-gs-rhythm="bold"] .gs-section[data-gs-block="cta"] .gs-btn{background:var(--s-bg);color:var(--s-primary)}.gs-root[data-gs-rhythm="bold"] .gs-section[data-gs-block="stats"] .gs-card{background:color-mix(in srgb,var(--s-bg) 12%,transparent);border-color:color-mix(in srgb,var(--s-on-primary) 24%,transparent)}.gs-section h1,.gs-section h2,.gs-section h3,.gs-section h4{font-family:var(--s-font-heading);line-height:1.12;letter-spacing:-0.02em;margin:0 0 12px}.gs-section h2{font-weight:700;letter-spacing:-0.015em}.gs-section h3{font-weight:600;letter-spacing:-0.01em}.gs-hero-grid{display:grid;gap:36px;grid-template-columns:1.1fr .9fr;align-items:center}.gs-hero-media img{display:block;width:100%;max-height:440px;object-fit:cover;border-radius:var(--s-radius);box-shadow:0 18px 36px -22px color-mix(in srgb,var(--s-text) 28%,transparent)}.gs-section[data-gs-block="hero"][data-gs-no-media="true"]{padding-block:calc(var(--s-section-pad) * 1.15);background-image:radial-gradient(ellipse 80% 65% at 85% 15%,color-mix(in srgb,var(--s-accent) 16%,transparent),transparent 70%),radial-gradient(ellipse 70% 60% at 15% 85%,color-mix(in srgb,var(--s-primary) 10%,transparent),transparent 65%)}.gs-section[data-gs-block="hero"][data-gs-no-media="true"][data-gs-layout="statement"]{background:var(--s-primary)}.gs-section[data-gs-block="hero"][data-gs-no-media="true"] .gs-hero-copy{max-width:740px}.gs-section[data-gs-layout="centered"] .gs-hero-copy{text-align:center;margin-inline:auto;max-width:680px}.gs-section[data-gs-layout="centered"] .gs-hero-actions{justify-content:center}.gs-section[data-gs-layout="minimal"]{padding-block:calc(var(--s-section-pad) * 1.15);border-bottom:1px solid var(--s-border)}.gs-section[data-gs-layout="minimal"] h1{font-size:clamp(2.5rem,6vw,4.5rem);letter-spacing:-0.025em;max-width:16ch;text-transform:uppercase}.gs-section[data-gs-layout="editorial"] .gs-hero-grid{grid-template-columns:1.2fr .8fr;align-items:end}.gs-section[data-gs-layout="editorial"] h1{font-size:clamp(2.6rem,5.2vw,4.2rem);font-weight:500;letter-spacing:-0.025em}.gs-section[data-gs-layout="statement"]{background:var(--s-primary);color:var(--s-on-primary);padding-block:calc(var(--s-section-pad) * 1.25);border-bottom:2px solid var(--s-accent)}.gs-section[data-gs-layout="statement"] h1,.gs-section[data-gs-layout="statement"] p{color:var(--s-on-primary)}.gs-section[data-gs-layout="statement"] .gs-badge{color:var(--s-accent)}.gs-section[data-gs-layout="statement"] .gs-btn{background:var(--s-accent);color:var(--s-primary)}.gs-section[data-gs-layout="statement"] .gs-btn--secondary{background:transparent;color:var(--s-on-primary);border-color:color-mix(in srgb,var(--s-on-primary) 55%,transparent)}.gs-section[data-gs-layout="arch"]{background:linear-gradient(155deg,color-mix(in srgb,var(--s-accent) 26%,var(--s-bg)) 0%,var(--s-bg) 52%,color-mix(in srgb,var(--s-soft) 70%,var(--s-bg)) 100%)}.gs-section[data-gs-layout="arch"] .gs-hero-media img{border-radius:999px 999px var(--s-radius) var(--s-radius);max-height:460px;object-fit:cover}.gs-section[data-gs-layout="offset-frame"] .gs-hero-media{padding:12px;background:var(--s-soft);border-radius:var(--s-radius);box-shadow:14px 14px 0 var(--s-accent)}.gs-section[data-gs-layout="product-shot"]{background:radial-gradient(circle at 72% 28%,color-mix(in srgb,var(--s-primary) 26%,transparent),transparent 58%),radial-gradient(circle at 24% 72%,color-mix(in srgb,var(--s-accent) 18%,transparent),transparent 52%),var(--s-bg)}.gs-section[data-gs-layout="product-shot"] .gs-hero-media{padding:14px;background:color-mix(in srgb,var(--s-soft) 72%,transparent);backdrop-filter:blur(12px);border:1px solid color-mix(in srgb,var(--s-accent) 35%,var(--s-border));border-radius:calc(var(--s-radius) * 1.4);box-shadow:0 28px 60px -18px color-mix(in srgb,var(--s-primary) 45%,transparent)}.gs-section[data-gs-layout="fullbleed"]{position:relative;overflow:hidden;background:linear-gradient(145deg,color-mix(in srgb,var(--s-bg) 82%,var(--s-primary)),var(--s-bg));color:var(--s-text);border-bottom:1px solid var(--s-border)}.gs-section[data-gs-layout="fullbleed"] .gs-badge{color:var(--s-accent)}.gs-section[data-gs-layout="card-over-image"] .gs-hero-grid{position:relative;display:block}.gs-section[data-gs-layout="card-over-image"] .gs-hero-media img{max-height:460px}.gs-section[data-gs-layout="card-over-image"] .gs-hero-copy{position:relative;z-index:2;max-width:560px;background:var(--s-bg);padding:28px;border-radius:var(--s-radius);border:1px solid var(--s-border);margin-top:-120px;box-shadow:0 18px 40px -16px color-mix(in srgb,var(--s-text) 16%,transparent)}.gs-section[data-gs-layout="diagonal"]{background:linear-gradient(168deg,var(--s-soft) 58%,var(--s-bg) 58.3%)}.gs-btn{display:inline-flex;align-items:center;justify-content:center;padding:12px 22px;border-radius:var(--s-btn-radius);background:var(--s-primary);color:var(--s-on-primary);font-weight:600;text-decoration:none;border:1px solid transparent;cursor:pointer;font-family:inherit;font-size:.96rem;white-space:nowrap;box-shadow:0 1px 2px color-mix(in srgb,var(--s-text) 10%,transparent);transition:transform 150ms ease,opacity 150ms ease,border-color 150ms ease,box-shadow 150ms ease}.gs-btn:hover{opacity:.93;transform:translateY(-1px)}.gs-btn:disabled{opacity:.6;cursor:not-allowed;transform:none}.gs-btn--secondary{background:transparent;color:var(--s-primary);border-color:var(--s-primary);box-shadow:none}.gs-grid{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.gs-grid[data-gs-layout="bento"]>:first-child{grid-column:span 2;background:var(--s-soft)}.gs-grid[data-gs-layout="mosaic"]{grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}.gs-grid[data-gs-layout="mosaic"]>:first-child img{height:240px}.gs-grid[data-gs-layout="masonry"]{grid-template-columns:repeat(12,minmax(0,1fr));gap:18px;align-items:start}.gs-grid[data-gs-layout="masonry"]>*:nth-child(3n+1){grid-column:span 7}.gs-grid[data-gs-layout="masonry"]>*:nth-child(3n+2){grid-column:span 5}.gs-grid[data-gs-layout="masonry"]>*:nth-child(3n){grid-column:span 12}.gs-grid[data-gs-layout="masonry"] .gs-card{padding:0;overflow:hidden;border:0;background:transparent}.gs-grid[data-gs-layout="masonry"] .gs-card-img{height:280px;margin-bottom:0}.gs-grid[data-gs-layout="masonry"] .gs-card-body{padding:12px 2px}.gs-grid[data-gs-layout="strip"]{display:flex;gap:18px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:8px}.gs-grid[data-gs-layout="strip"]>*{flex:0 0 300px;scroll-snap-align:start}.gs-grid[data-gs-layout="index-list"],.gs-grid[data-gs-layout="table-list"],.gs-grid[data-gs-layout="alternating"],.gs-grid[data-gs-layout="menu-list"],.gs-grid[data-gs-layout="stacked"]{grid-template-columns:1fr;gap:0}.gs-grid[data-gs-layout="index-list"] .gs-card{display:flex;align-items:center;gap:20px;border:0;border-bottom:1px solid var(--s-border);border-radius:0;padding:20px 8px;background:transparent;box-shadow:none}.gs-grid[data-gs-layout="index-list"] .gs-card:hover{background:color-mix(in srgb,var(--s-accent) 10%,transparent);transform:none}.gs-grid[data-gs-layout="index-list"] .gs-card-img{width:110px;height:76px;margin-bottom:0;flex-shrink:0}.gs-grid[data-gs-layout="table-list"] .gs-card{display:flex;justify-content:space-between;align-items:center;gap:16px;border:0;border-bottom:1px solid var(--s-border);border-radius:0;padding:14px 4px;background:transparent;box-shadow:none}.gs-grid[data-gs-layout="menu-list"] .gs-card{display:flex;justify-content:space-between;align-items:baseline;gap:16px;flex-wrap:wrap;border:0;border-bottom:1px dashed var(--s-border);border-radius:0;padding:14px 4px;background:transparent;box-shadow:none}.gs-grid[data-gs-layout="compact"]{grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}.gs-grid[data-gs-layout="three-col"]{grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px}.gs-grid[data-gs-layout="logo-strip"]{grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}.gs-grid[data-gs-layout="logo-strip"] .gs-card{text-align:center;padding:14px;background:var(--s-soft)}.gs-grid[data-gs-layout="quick-strip"]{grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}.gs-columns{display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}.gs-card{background:var(--s-bg);border:1px solid var(--s-border);border-radius:var(--s-radius);padding:22px;box-shadow:0 2px 10px -6px color-mix(in srgb,var(--s-text) 14%,transparent);transition:border-color 150ms ease,transform 150ms ease,box-shadow 150ms ease}.gs-card:hover{border-color:color-mix(in srgb,var(--s-primary) 35%,var(--s-border));box-shadow:0 10px 24px -14px color-mix(in srgb,var(--s-text) 18%,transparent)}.gs-card[data-gs-highlighted="true"]{border-color:var(--s-primary);background:var(--s-soft);box-shadow:0 16px 34px -18px color-mix(in srgb,var(--s-primary) 35%,transparent)}.gs-card-img{width:100%;height:190px;object-fit:cover;border-radius:var(--s-radius);margin-bottom:14px;display:block}.gs-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.gs-card-sub{font-size:.875rem;color:var(--s-muted);margin:0 0 6px}.gs-card-copy{margin:0;color:var(--s-text)}.gs-card-author{margin:10px 0 0;font-weight:600;font-size:.9rem;color:var(--s-muted)}.gs-card-list{margin:12px 0 0;padding-left:18px;font-size:.9rem;color:var(--s-muted);display:grid;gap:4px}.gs-index-num{font-family:var(--s-font-body);font-size:.82rem;font-weight:600;color:var(--s-accent);min-width:2.2rem;font-variant-numeric:tabular-nums}.gs-meta-tag{margin:0 0 6px;font-size:.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--s-accent)}.gs-meta-row{margin:0 0 8px;font-size:.85rem;font-weight:600;color:var(--s-muted);font-variant-numeric:tabular-nums}.gs-price{font-weight:700;color:var(--s-primary);font-variant-numeric:tabular-nums;white-space:nowrap}.gs-inline-link{font-weight:700;color:var(--s-primary);text-decoration:underline;text-underline-offset:4px}.gs-badge{display:inline-flex;align-items:center;gap:6px;font-size:.78rem;font-weight:700;color:var(--s-primary);background:color-mix(in srgb,var(--s-primary) 10%,transparent);padding:4px 10px;border-radius:var(--s-btn-radius);margin-bottom:12px;letter-spacing:.06em;text-transform:uppercase}.gs-stat-val{font-family:var(--s-font-heading);font-size:2.1rem;font-weight:700;color:var(--s-primary);margin:0 0 4px;font-variant-numeric:tabular-nums}.gs-tabs-wrap,.gs-billing-wrap{margin-top:20px}.gs-tablist,.gs-billing-toggle{display:inline-flex;flex-wrap:wrap;gap:8px;padding:4px;border-radius:var(--s-btn-radius);background:var(--s-soft);border:1px solid var(--s-border)}.gs-tab-btn{padding:8px 16px;border-radius:var(--s-btn-radius);border:0;background:transparent;color:var(--s-text);font:inherit;font-size:.9rem;font-weight:600;cursor:pointer;white-space:nowrap}.gs-tab-btn.is-active{background:var(--s-primary);color:var(--s-on-primary)}.gs-tab-feature{margin-top:16px;display:flex;align-items:center;gap:18px;padding:16px;border-radius:var(--s-radius);background:var(--s-soft);border:1px solid var(--s-border);flex-wrap:wrap}.gs-tab-feature-img{width:120px;height:86px;object-fit:cover;border-radius:var(--s-radius);flex-shrink:0}.gs-tab-intro{margin:0;max-width:58ch;color:var(--s-muted)}.gs-expand-btn{padding:6px 12px;border:1px solid var(--s-border);border-radius:var(--s-btn-radius);background:var(--s-soft);color:var(--s-text);font:inherit;font-size:.85rem;font-weight:600;cursor:pointer}.gs-expand-panel{margin:10px 0 0;padding-top:10px;border-top:1px solid var(--s-border);font-size:.9rem;color:var(--s-muted)}.gs-ba-compare{border:1px solid var(--s-border);border-radius:var(--s-radius);padding:18px;background:var(--s-soft);display:grid;gap:14px}.gs-ba-split{display:grid;grid-template-columns:1fr 1fr;gap:16px}.gs-ba-pane{background:var(--s-bg);border:1px solid var(--s-border);border-radius:var(--s-radius);padding:14px}.gs-ba-range-label{display:flex;align-items:center;gap:12px;font-size:.85rem;font-weight:600;color:var(--s-muted)}.gs-ba-range{flex:1;accent-color:var(--s-primary)}.gs-newsletter-form{display:flex;flex-wrap:wrap;gap:10px;max-width:460px;margin-top:18px}.gs-newsletter-form .gs-input{flex:1;min-width:210px}.gs-split-feature{display:grid;gap:28px;grid-template-columns:1fr 1fr;align-items:center}.gs-split-feature[data-gs-no-media="true"]{grid-template-columns:1fr;background:var(--s-soft);border:1px solid var(--s-border);border-left:4px solid var(--s-primary);border-radius:var(--s-radius);padding:32px}.gs-split-feature[data-gs-reverse="true"] .gs-split-media{order:2}.gs-split-media img{width:100%;max-height:380px;object-fit:cover;border-radius:var(--s-radius);display:block}.gs-form{display:grid;gap:14px;max-width:560px;margin-top:20px}.gs-field{display:grid;gap:6px;text-align:left}.gs-field label{font-size:.9rem;font-weight:600;color:var(--s-text)}.gs-input,.gs-textarea{width:100%;padding:10px 12px;border:1px solid var(--s-border);border-radius:var(--s-radius);background:var(--s-bg);color:var(--s-text);font:inherit}.gs-textarea{min-height:120px;resize:vertical}.gs-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}.gs-form-status{margin:4px 0 0;font-size:.92rem;font-weight:500;min-height:1.25em;color:var(--s-primary)}.gs-form-status[data-state="error"]{color:var(--s-text)}.gs-accordion{display:grid;gap:10px;margin-top:20px}.gs-accordion-item{background:var(--s-bg);border:1px solid var(--s-border);border-radius:var(--s-radius);overflow:hidden}.gs-accordion-trigger{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;background:transparent;border:0;color:var(--s-text);font:inherit;font-weight:600;text-align:left;cursor:pointer}.gs-accordion-panel{padding:0 18px 16px;color:var(--s-muted)}.gs-footer{border-top:1px solid var(--s-border);background:var(--s-soft);padding-block:44px;font-size:.925rem}.gs-footer a{color:var(--s-text);text-decoration:none;opacity:.85}.gs-footer a:hover{color:var(--s-accent);opacity:1}.gs-watermark{margin-top:16px;font-size:.8rem;opacity:.75}.gs-ga-banner{position:fixed;bottom:16px;left:16px;right:16px;max-width:460px;margin-inline:auto;z-index:60;background:var(--s-bg);color:var(--s-text);border:1px solid var(--s-border);border-radius:var(--s-radius);padding:16px;box-shadow:0 20px 44px -16px color-mix(in srgb,var(--s-text) 28%,transparent);font-family:var(--s-font-body)}.gs-ga-banner p{margin:0 0 12px;font-size:.875rem;line-height:1.45}.gs-ga-actions{display:flex;flex-wrap:wrap;gap:8px}.gs-ga-btn{padding:8px 14px;border-radius:var(--s-btn-radius);border:1px solid var(--s-border);background:var(--s-soft);color:var(--s-text);font:inherit;font-size:.82rem;font-weight:600;cursor:pointer}.gs-ga-btn--primary{background:var(--s-primary);color:var(--s-on-primary);border-color:var(--s-primary)}.gs-root[data-gs-template="law-firm"] .gs-header{border-bottom:2px solid var(--s-accent)}.gs-root[data-gs-template="developer-portfolio"]{background-image:repeating-linear-gradient(90deg,color-mix(in srgb,var(--s-border) 32%,transparent) 0 1px,transparent 1px calc(100% / 12))}.gs-root[data-gs-template="software-company"]{background-image:linear-gradient(to right,color-mix(in srgb,var(--s-border) 30%,transparent) 1px,transparent 1px),linear-gradient(to bottom,color-mix(in srgb,var(--s-border) 30%,transparent) 1px,transparent 1px);background-size:48px 48px}.gs-root[data-gs-template="software-company"] .gs-card{background:color-mix(in srgb,var(--s-soft) 78%,transparent);backdrop-filter:blur(10px)}.gs-root[data-gs-template="software-company"] .gs-card:hover{border-color:var(--s-accent)}.gs-root[data-gs-template="salon-beauty"] .gs-card-img{border-radius:999px 999px var(--s-radius) var(--s-radius)}.gs-root[data-gs-template="creative-studio"] .gs-section{border-bottom:1px solid var(--s-border)}@container site (max-width:740px){.gs-hero-grid,.gs-split-feature,.gs-ba-split{grid-template-columns:1fr}.gs-grid[data-gs-layout="bento"]>:first-child,.gs-grid[data-gs-layout="masonry"]>*{grid-column:span 1}.gs-section[data-gs-layout="card-over-image"] .gs-hero-copy{margin-top:16px}.gs-split-feature[data-gs-reverse="true"] .gs-split-media{order:0}}@container site (max-width:639px){.gs-nav-toggle{display:inline-flex}.gs-nav{display:none;width:100%;flex-direction:column;align-items:flex-start;padding-top:12px;border-top:1px solid var(--s-border)}.gs-nav[data-open="true"]{display:flex}}` + SUBSCRIBE_CSS + SHOWCASE_CSS;

export const RENDERER_CSS = BASE_CSS;

export type RenderImage = {
  id?: string;
  src: string;
  alt?: string;
  width?: number;
  height?: number;
  mime?: string | null;
};

export type RenderNavItem = {
  label: string;
  href: string;
  pageId?: string;
};

export type RenderContext = {
  mode: "editor" | "publish";
  contactEnabled?: boolean;
  subscribeEnabled?: boolean;
  showcaseEnabled?: boolean;
  theme?: Theme;
  hours?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  socialLinks?: { network: string; url: string }[];
  getImage?: (imageId: string) => RenderImage | null;
  getPageHref?: (pageId: string) => string;
  getField?: (key: string) => string | null;
};

export function SiteRoot({
  theme,
  children,
}: {
  theme?: Theme | null;
  children: React.ReactNode;
}) {
  const tokens = themeTokens(theme);
  const rhythm = theme?.design?.rhythm ?? "even";
  const fontsUrl = themeGoogleFontsUrl(theme);
  return (
    <div
      className="gs-root"
      data-gs-rhythm={rhythm}
      data-gs-template={theme?.presetId || undefined}
      style={tokens as React.CSSProperties}
    >
      {fontsUrl ? <link rel="stylesheet" href={fontsUrl} /> : null}
      {children}
    </div>
  );
}

export function SiteHeader({
  businessName,
  nav = [],
  logoUrl,
  tagline,
  theme,
  phone,
}: {
  businessName: string;
  nav?: RenderNavItem[];
  watermark?: boolean;
  theme?: Theme | null;
  logoUrl?: string | null;
  tagline?: string | null;
  businessType?: string | null;
  phone?: string | null;
}) {
  const headerStyle = theme?.header?.style ?? "classic";
  return (
    <header className="gs-header" data-gs-header={headerStyle}>
      <div className="gs-container gs-header-inner">
        <a href="/" className="gs-brand">
          {logoUrl ? (
            <img src={logoUrl} alt={businessName} style={{ height: 32, width: "auto" }} />
          ) : (
            <span>{businessName}</span>
          )}
          {tagline ? (
            <span style={{ display: "block", fontSize: "0.75rem", fontWeight: 400, opacity: 0.75 }}>
              {tagline}
            </span>
          ) : null}
        </a>
        {phone && headerStyle === "centered" ? (
          <a href={`tel:${phone.replace(/[^+\d]/g, "")}`} className="gs-header-utility">
            {phone}
          </a>
        ) : null}
        {nav.length > 0 ? (
          <>
            <button
              type="button"
              className="gs-nav-toggle"
              aria-expanded={false}
              aria-label="Toggle navigation"
            >
              Menu
            </button>
            <nav className="gs-nav" aria-label="Main navigation" data-open="false">
              {nav.map((item) => (
                <a key={`${item.href}-${item.label}`} href={item.href}>
                  {item.label}
                </a>
              ))}
            </nav>
          </>
        ) : null}
      </div>
    </header>
  );
}

export function SiteFooter({
  businessName,
  phone,
  email,
  address,
  hours,
  nav = [],
  showWatermark,
  tagline,
  socialLinks = [],
  reportHref,
}: {
  businessName: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  hours?: string | null;
  nav?: RenderNavItem[];
  showWatermark?: boolean;
  theme?: Theme | null;
  tagline?: string | null;
  socialLinks?: { network: string; url: string }[];
  reportHref?: string;
}) {
  return (
    <footer className="gs-footer">
      <div className="gs-container">
        <div className="gs-grid">
          <div>
            <p style={{ fontWeight: 700, margin: "0 0 6px" }}>{businessName}</p>
            {tagline ? <p style={{ margin: "0 0 8px", opacity: 0.8 }}>{tagline}</p> : null}
            {address ? <p style={{ margin: "0 0 4px" }}>{address}</p> : null}
            {hours ? <p style={{ margin: "0 0 4px" }}>{hours}</p> : null}
          </div>
          <div>
            {phone ? <p style={{ margin: "0 0 4px" }}>{phone}</p> : null}
            {email ? <p style={{ margin: "0 0 4px" }}>{email}</p> : null}
            {socialLinks.length > 0 ? (
              <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
                {socialLinks.map((link) => (
                  <a key={`${link.network}-${link.url}`} href={sanitizeLinkUrl(link.url)} rel="noopener noreferrer">
                    {link.network}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
          {nav.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {nav.map((item) => (
                <a key={`${item.href}-${item.label}`} href={sanitizeLinkUrl(item.href)}>
                  {item.label}
                </a>
              ))}
            </div>
          ) : null}
        </div>
        {showWatermark ? (
          <p className="gs-watermark" data-gs-protect="1">
            Built with Get-On
          </p>
        ) : null}
        {reportHref ? (
          <p style={{ marginTop: 12, fontSize: "0.75rem", opacity: 0.7 }}>
            <a href={sanitizeLinkUrl(reportHref)}>Report abuse</a>
          </p>
        ) : null}
      </div>
    </footer>
  );
}

export function sanitizeLinkUrl(raw: unknown): string {
  if (typeof raw !== "string") return "#";
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, "").trim();
  if (!cleaned) return "#";
  if (cleaned.startsWith("//") || cleaned.startsWith("\\\\")) return "#";
  if (cleaned.startsWith("/")) {
    return cleaned.startsWith("//") || cleaned.includes("\\") ? "#" : cleaned;
  }
  if (cleaned.startsWith("#")) return cleaned;
  if (/^(https?:|mailto:|tel:)/i.test(cleaned)) {
    if (/^https?:/i.test(cleaned)) {
      try {
        const parsed = new URL(cleaned);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "#";
      } catch {
        return "#";
      }
    }
    return cleaned;
  }
  return "#";
}

export function resolveLinkHref(link: unknown, ctx?: RenderContext): string {
  if (typeof link === "string") return sanitizeLinkUrl(link);
  if (!link || typeof link !== "object") return "#";
  const rec = link as Record<string, unknown>;
  if (rec.type === "url" && typeof rec.url === "string") return sanitizeLinkUrl(rec.url);
  if (rec.type === "email" && typeof rec.email === "string") {
    return sanitizeLinkUrl(`mailto:${rec.email.trim()}`);
  }
  if (rec.type === "phone" && typeof rec.phone === "string") {
    return sanitizeLinkUrl(`tel:${rec.phone.trim()}`);
  }
  if (rec.type === "anchor" && typeof rec.anchor === "string") {
    return sanitizeLinkUrl(`#${rec.anchor.trim().replace(/^#/, "")}`);
  }
  if (rec.type === "page" && typeof rec.pageId === "string" && ctx?.getPageHref) {
    return sanitizeLinkUrl(ctx.getPageHref(rec.pageId));
  }
  return "#";
}

function toResolvedMedia(imageId: unknown, ctx?: RenderContext): ResolvedMedia {
  if (typeof imageId !== "string" || !imageId.trim() || !ctx?.getImage) return null;
  const img = ctx.getImage(imageId);
  return img ? { src: img.src, alt: img.alt } : null;
}

function resolveItems(
  rawItems: Array<Record<string, unknown>>,
  ctx?: RenderContext,
  numbered = false,
): ResolvedItem[] {
  return rawItems.map((item) => {
    const imgId = item.imageId ?? item.photoId;
    const afterId = item.afterImageId;
    return {
      ...item,
      _numbered: numbered,
      _img: toResolvedMedia(imgId, ctx),
      _afterImg: toResolvedMedia(afterId, ctx),
      _href: item.buttonLink ? resolveLinkHref(item.buttonLink, ctx) : undefined,
    };
  });
}

function renderVideoEmbedUrl(raw: string): { kind: "iframe" | "video"; url: string } | null {
  const url = raw.trim();
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.hostname.includes("youtube.com")) {
      const id = parsed.searchParams.get("v");
      if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return { kind: "iframe", url: `https://www.youtube-nocookie.com/embed/${id}` };
      }
    }
    if (parsed.hostname === "youtu.be") {
      const id = parsed.pathname.slice(1);
      if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return { kind: "iframe", url: `https://www.youtube-nocookie.com/embed/${id}` };
      }
    }
    if (parsed.hostname.includes("vimeo.com")) {
      const id = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
      if (/^\d{4,16}$/.test(id)) {
        return { kind: "iframe", url: `https://player.vimeo.com/video/${id}` };
      }
    }
    if (/\.(mp4|m4v|webm|mov|ogg)(\?.*)?$/i.test(parsed.pathname)) {
      return { kind: "video", url: parsed.toString() };
    }
  } catch {
    return null;
  }
  return null;
}

const SmartBlock = React.memo(function SmartBlock({
  type,
  props,
  ctx,
  nodeId,
}: {
  type: string;
  props: Record<string, unknown>;
  ctx?: RenderContext;
  nodeId?: string;
}) {
  const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
  const heading = typeof props.heading === "string" ? props.heading : "";
  const subheading = typeof props.subheading === "string" ? props.subheading : "";
  const text = typeof props.text === "string" ? props.text : "";
  const imageId = typeof props.imageId === "string" ? props.imageId : "";
  const layout = typeof props.layout === "string" ? props.layout : "";
  const tone = typeof props.tone === "string" ? props.tone : "";
  const img = imageId && ctx?.getImage ? ctx.getImage(imageId) : null;
  const rawItems = Array.isArray(props.items)
    ? (props.items as Array<Record<string, unknown>>)
    : [];
  const numbered = type === "steps" || layout === "index-list";
  const resolvedItems = resolveItems(rawItems, ctx, numbered);

  if (type === "video") {
    const videoId = typeof props.videoId === "string" ? props.videoId : "";
    const uploaded = videoId && ctx?.getImage ? ctx.getImage(videoId) : null;
    const embed = typeof props.url === "string" ? renderVideoEmbedUrl(props.url) : null;
    return (
      <section
        className="gs-section"
        data-gs-node={nodeId}
        data-gs-block={type}
        data-gs-tone={tone || undefined}
      >
        <div className="gs-container">
          {heading ? <h2 data-gs-part="heading" style={{ fontSize: "clamp(1.5rem, 2.5vw, 2.25rem)" }}>{heading}</h2> : null}
          {uploaded ? (
            <video
              src={uploaded.src}
              controls
              playsInline
              style={{ width: "100%", borderRadius: "var(--s-radius)", maxHeight: 520, marginTop: heading ? 16 : 0 }}
            />
          ) : embed?.kind === "video" ? (
            <video
              src={embed.url}
              controls
              playsInline
              style={{ width: "100%", borderRadius: "var(--s-radius)", maxHeight: 520, marginTop: heading ? 16 : 0 }}
            />
          ) : embed?.kind === "iframe" ? (
            <iframe
              src={embed.url}
              title={String(props.title ?? heading ?? "Embedded video")}
              allowFullScreen
              style={{ width: "100%", aspectRatio: "16 / 9", border: 0, borderRadius: "var(--s-radius)", marginTop: heading ? 16 : 0 }}
            />
          ) : null}
        </div>
      </section>
    );
  }

  if (type === "contact-form") {
    const showName = props.showName !== false;
    const showPhone = Boolean(props.showPhone);
    const phoneRequired = Boolean(props.phoneRequired) && showPhone;
    const submitLabel =
      typeof props.submitLabel === "string" && props.submitLabel.trim()
        ? props.submitLabel.trim()
        : typeof props.buttonLabel === "string" && props.buttonLabel.trim()
          ? props.buttonLabel.trim()
          : "Send message";

    return (
      <section
        id="contact"
        className="gs-section gs-section--soft"
        data-gs-node={nodeId}
        data-gs-block={type}
        data-gs-tone={tone || undefined}
      >
        <div className="gs-container">
          {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
          {heading ? <h2 data-gs-part="heading" style={{ fontSize: "clamp(1.5rem, 2.5vw, 2.25rem)" }}>{heading}</h2> : null}
          {subheading ? <p data-gs-part="subheading" style={{ fontSize: "1.125rem", opacity: 0.85, maxWidth: "60ch" }}>{subheading}</p> : null}
          {text ? <p data-gs-part="text" style={{ maxWidth: "65ch" }}>{text}</p> : null}
          {ctx?.contactEnabled === false && ctx.mode === "editor" ? (
            <p className="gs-card" style={{ maxWidth: 560, marginTop: 16 }}>
              Enable the Contact forms plugin to start receiving visitor messages from this form.
            </p>
          ) : null}
          <ContactFormClient
            showName={showName}
            showPhone={showPhone}
            phoneRequired={phoneRequired}
            submitLabel={submitLabel}
          />
        </div>
      </section>
    );
  }

  if (type === "subscribe-form") {
    const showName = Boolean(props.showName);
    const showPhone = Boolean(props.showPhone);
    const showEmail =
      typeof props.showEmail === "boolean" ? props.showEmail || (!showName && !showPhone) : true;
    const subLayout = typeof props.layout === "string" && props.layout ? props.layout : "inline-bar";
    const subDesign = typeof props.design === "string" && props.design ? props.design : "soft";
    const submitLabel =
      typeof props.submitLabel === "string" && props.submitLabel.trim()
        ? props.submitLabel.trim()
        : typeof props.buttonLabel === "string" && props.buttonLabel.trim()
          ? props.buttonLabel.trim()
          : "Subscribe";
    const successMessage =
      typeof props.successMessage === "string" && props.successMessage.trim()
        ? props.successMessage.trim()
        : "You're subscribed! Thanks for joining.";

    return (
      <section
        className="gs-section gs-subscribe-section"
        data-gs-node={nodeId}
        data-gs-block={type}
        data-gs-layout={subLayout}
        data-gs-design={subDesign}
        data-gs-tone={tone || undefined}
      >
        <div className="gs-container">
          <div className="gs-subscribe-shell" data-gs-layout={subLayout} data-gs-design={subDesign}>
            <div className="gs-subscribe-copy">
              {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
              {heading ? <h2 data-gs-part="heading" style={{ fontSize: "clamp(1.4rem, 2.4vw, 2.1rem)" }}>{heading}</h2> : null}
              {subheading ? <p data-gs-part="subheading" style={{ fontSize: "1.05rem", opacity: 0.88, maxWidth: "56ch" }}>{subheading}</p> : null}
              {text ? <p data-gs-part="text" style={{ marginTop: 8, maxWidth: "60ch", opacity: 0.85 }}>{text}</p> : null}
              {ctx?.subscribeEnabled === false && ctx.mode === "editor" ? (
                <p className="gs-card" style={{ maxWidth: 520, marginTop: 14, color: "var(--s-text)", background: "var(--s-bg)" }}>
                  Turn on the Subscriptions plugin in Plugins to start recording subscribers on your live website.
                </p>
              ) : null}
            </div>
            <SubscribeFormClient
              showName={showName}
              showEmail={showEmail}
              showPhone={showPhone}
              layout={subLayout}
              design={subDesign}
              submitLabel={submitLabel}
              successMessage={successMessage}
              namePlaceholder={typeof props.namePlaceholder === "string" ? props.namePlaceholder : undefined}
              emailPlaceholder={typeof props.emailPlaceholder === "string" ? props.emailPlaceholder : undefined}
              phonePlaceholder={typeof props.phonePlaceholder === "string" ? props.phonePlaceholder : undefined}
            />
          </div>
        </div>
      </section>
    );
  }

  if (type === "showcase") {
    if (ctx?.showcaseEnabled === false && ctx.mode === "publish") {
      return null;
    }
    const showcaseLayout = typeof props.layout === "string" && props.layout ? props.layout : "cards-grid";
    const showFilters = props.showFilters !== false;
    const showDetails = props.showDetails !== false;
    const columns = typeof props.columns === "string" && props.columns ? props.columns : "auto";
    const aspect = typeof props.aspect === "string" && props.aspect ? props.aspect : "landscape";
    const showcaseActions =
      (typeof props.buttonLabel === "string" && props.buttonLabel) ||
      (typeof props.button2Label === "string" && props.button2Label) ? (
        <div className="gs-hero-actions" style={{ marginTop: 20, display: "flex", gap: 12, flexWrap: "wrap" }}>
          {typeof props.buttonLabel === "string" && props.buttonLabel ? (
            <a href={resolveLinkHref(props.buttonLink, ctx)} data-gs-part="button" className="gs-btn">
              {props.buttonLabel}
            </a>
          ) : null}
          {typeof props.button2Label === "string" && props.button2Label ? (
            <a href={resolveLinkHref(props.button2Link, ctx)} data-gs-part="button2" className="gs-btn gs-btn--secondary">
              {props.button2Label}
            </a>
          ) : null}
        </div>
      ) : null;

    return (
      <section
        className="gs-section"
        data-gs-node={nodeId}
        data-gs-block={type}
        data-gs-layout={showcaseLayout}
        data-gs-tone={tone || undefined}
      >
        <div className="gs-container">
          {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
          {heading ? <h2 data-gs-part="heading" style={{ fontSize: "clamp(1.5rem, 2.5vw, 2.25rem)" }}>{heading}</h2> : null}
          {subheading ? <p data-gs-part="subheading" style={{ fontSize: "1.125rem", opacity: 0.85, maxWidth: "60ch" }}>{subheading}</p> : null}
          {text ? <p data-gs-part="text" style={{ maxWidth: "65ch" }}>{text}</p> : null}
          {showcaseActions}
          {ctx?.showcaseEnabled === false && ctx.mode === "editor" ? (
            <p className="gs-card" style={{ maxWidth: 560, marginTop: 14 }}>
              Turn on the Showcase &amp; Lists plugin in Plugins to display this section on your live website.
            </p>
          ) : null}
          {resolvedItems.length > 0 ? (
            <div data-gs-part="items">
              <ShowcaseClient
                items={resolvedItems}
                layout={showcaseLayout}
                showFilters={showFilters}
                showDetails={showDetails}
                columns={columns}
                aspect={aspect}
              />
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  const actions =
    (typeof props.buttonLabel === "string" && props.buttonLabel) ||
    (typeof props.button2Label === "string" && props.button2Label) ? (
      <div className="gs-hero-actions" style={{ marginTop: 20, display: "flex", gap: 12, flexWrap: "wrap" }}>
        {typeof props.buttonLabel === "string" && props.buttonLabel ? (
          <a href={resolveLinkHref(props.buttonLink, ctx)} data-gs-part="button" className="gs-btn">
            {props.buttonLabel}
          </a>
        ) : null}
        {typeof props.button2Label === "string" && props.button2Label ? (
          <a href={resolveLinkHref(props.button2Link, ctx)} data-gs-part="button2" className="gs-btn gs-btn--secondary">
            {props.button2Label}
          </a>
        ) : null}
      </div>
    ) : null;

  if (type === "image-text") {
    const reverse = layout === "split-reverse";
    return (
      <section
        className="gs-section"
        data-gs-node={nodeId}
        data-gs-block={type}
        data-gs-layout={layout || undefined}
        data-gs-tone={tone || undefined}
        data-gs-no-media={!img ? "true" : undefined}
      >
        <div className="gs-container">
          <div
            className="gs-split-feature"
            data-gs-reverse={reverse ? "true" : undefined}
            data-gs-no-media={!img ? "true" : undefined}
          >
            {img ? (
              <div className="gs-split-media" data-gs-part="image">
                <img src={img.src} width={img.width} height={img.height} loading="lazy" decoding="async" alt={img.alt ?? heading ?? ""} />
              </div>
            ) : null}
            <div>
              {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
              {heading ? <h2 data-gs-part="heading" style={{ fontSize: "clamp(1.5rem, 2.5vw, 2.25rem)" }}>{heading}</h2> : null}
              {subheading ? <p data-gs-part="subheading" style={{ fontSize: "1.125rem", opacity: 0.85 }}>{subheading}</p> : null}
              {text ? <p data-gs-part="text" style={{ maxWidth: "60ch" }}>{text}</p> : null}
              {actions}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (type === "newsletter") {
    return (
      <section
        className="gs-section gs-section--soft"
        data-gs-node={nodeId}
        data-gs-block={type}
        data-gs-layout={layout || undefined}
        data-gs-tone={tone || undefined}
      >
        <div className="gs-container">
          <div className="gs-card" style={{ maxWidth: 680, marginInline: "auto", padding: 28 }}>
            {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
            {heading ? <h2 data-gs-part="heading" style={{ fontSize: "clamp(1.5rem, 2.5vw, 2.1rem)" }}>{heading}</h2> : null}
            {subheading ? <p data-gs-part="subheading" style={{ opacity: 0.85, margin: "0 0 8px" }}>{subheading}</p> : null}
            {text ? <p data-gs-part="text" style={{ margin: 0 }}>{text}</p> : null}
            <NewsletterClient
              buttonLabel={typeof props.buttonLabel === "string" ? props.buttonLabel : "Subscribe"}
              placeholder={typeof props.placeholder === "string" ? props.placeholder : "you@example.com"}
            />
          </div>
        </div>
      </section>
    );
  }

  const rawTabs = Array.isArray(props.tabs)
    ? (props.tabs as Array<Record<string, unknown>>)
    : [];
  const resolvedTabs: ResolvedTab[] = rawTabs.map((tab, tIdx) => ({
    id: String(tab.id ?? `tab-${tIdx + 1}`),
    label: String(tab.label ?? `Category ${tIdx + 1}`),
    intro: typeof tab.intro === "string" ? tab.intro : undefined,
    featuredImage: toResolvedMedia(tab.featuredImageId ?? tab.imageId, ctx),
    items: Array.isArray(tab.items)
      ? resolveItems(tab.items as Array<Record<string, unknown>>, ctx, numbered)
      : [],
  }));

  const hasBillingToggle =
    type === "pricing" && resolvedItems.some((item) => typeof item.annualPrice === "string");
  const isExpandable =
    (type === "services" || type === "features") && Boolean(props.expandable);

  const isSplitHero =
    type === "hero" &&
    Boolean(img) &&
    layout !== "centered" &&
    layout !== "minimal" &&
    layout !== "fullbleed" &&
    layout !== "statement";

  return (
    <section
      className={`gs-section${type === "features" || type === "faq" || type === "testimonials" ? " gs-section--soft" : ""}`}
      data-gs-node={nodeId}
      data-gs-block={type}
      data-gs-layout={layout || undefined}
      data-gs-tone={tone || undefined}
      data-gs-no-media={type === "hero" && !img ? "true" : undefined}
    >
      <div className="gs-container">
        {isSplitHero && img ? (
          <div className="gs-hero-grid">
            {layout === "card-over-image" ? (
              <>
                <div className="gs-hero-media" data-gs-part="image">
                  <img src={img.src} width={img.width} height={img.height} loading="eager" fetchPriority="high" decoding="async" alt={img.alt ?? heading ?? ""} />
                </div>
                <div className="gs-hero-copy">
                  {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
                  {heading ? <h1 data-gs-part="heading" style={{ fontSize: "clamp(2rem, 4vw, 3.25rem)" }}>{heading}</h1> : null}
                  {subheading ? <p data-gs-part="subheading" style={{ fontSize: "1.125rem", opacity: 0.85, maxWidth: "60ch" }}>{subheading}</p> : null}
                  {text ? <p data-gs-part="text" style={{ maxWidth: "65ch" }}>{text}</p> : null}
                  {actions}
                </div>
              </>
            ) : (
              <>
                <div className="gs-hero-copy">
                  {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
                  {heading ? <h1 data-gs-part="heading" style={{ fontSize: "clamp(2rem, 4vw, 3.25rem)" }}>{heading}</h1> : null}
                  {subheading ? <p data-gs-part="subheading" style={{ fontSize: "1.125rem", opacity: 0.85, maxWidth: "60ch" }}>{subheading}</p> : null}
                  {text ? <p data-gs-part="text" style={{ maxWidth: "65ch" }}>{text}</p> : null}
                  {actions}
                </div>
                <div className="gs-hero-media" data-gs-part="image">
                  <img src={img.src} width={img.width} height={img.height} loading="eager" fetchPriority="high" decoding="async" alt={img.alt ?? heading ?? ""} />
                </div>
              </>
            )}
          </div>
        ) : (
          <div className={type === "hero" ? "gs-hero-copy" : undefined}>
            {eyebrow ? <p className="gs-badge" data-gs-part="eyebrow">{eyebrow}</p> : null}
            {heading ? (
              type === "hero" ? (
                <h1 data-gs-part="heading" style={{ fontSize: "clamp(2rem, 4.4vw, 3.5rem)" }}>{heading}</h1>
              ) : (
                <h2 data-gs-part="heading" style={{ fontSize: "clamp(1.5rem, 2.5vw, 2.25rem)" }}>{heading}</h2>
              )
            ) : null}
            {subheading ? (
              <p data-gs-part="subheading" style={{ fontSize: "1.125rem", opacity: 0.85, maxWidth: "60ch" }}>{subheading}</p>
            ) : null}
            {text ? <p data-gs-part="text" style={{ maxWidth: "65ch" }}>{text}</p> : null}
            {img ? (
              <img
                data-gs-part="image"
                src={img.src}
                alt={img.alt ?? heading ?? ""}
                style={{ width: "100%", maxHeight: 420, objectFit: "cover", borderRadius: "var(--s-radius)", marginTop: 20 }}
              />
            ) : null}
            {actions}
          </div>
        )}

        {resolvedTabs.length > 0 ? (
          <div data-gs-part="tabs">
            <TabbedItemsClient tabs={resolvedTabs} layout={layout || undefined} />
          </div>
        ) : type === "faq" && resolvedItems.length > 0 ? (
          <div data-gs-part="items">
            <FaqAccordionClient items={resolvedItems} />
          </div>
        ) : type === "before-after" && resolvedItems.length > 0 ? (
          <div data-gs-part="items">
            <BeforeAfterClient items={resolvedItems} />
          </div>
        ) : hasBillingToggle ? (
          <div data-gs-part="items">
            <PricingToggleClient items={resolvedItems} layout={layout || undefined} />
          </div>
        ) : isExpandable && resolvedItems.length > 0 ? (
          <div data-gs-part="items">
            <ExpandableCardsClient items={resolvedItems} layout={layout || undefined} />
          </div>
        ) : resolvedItems.length > 0 ? (
          <div className="gs-grid" data-gs-part="items" data-gs-layout={layout || undefined} style={{ marginTop: 24 }}>
            {resolvedItems.map((item, idx) => (
              <div
                key={idx}
                className="gs-card"
                data-gs-part={`item-${idx}`}
                data-gs-highlighted={item.highlighted ? "true" : undefined}
              >
                {renderCardMeta(item, idx)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
});

const NodeView = React.memo(function NodeView({
  node,
  ctx,
  classMap,
}: {
  node: ContentNode;
  ctx?: RenderContext;
  classMap: Map<string, string[]>;
}) {
  if (
    node.hidden === true ||
    (typeof node.hidden === "object" && node.hidden !== null && node.hidden.all === true)
  ) {
    return null;
  }
  const props = node.props ?? {};
  const extraClasses = [
    ...(node.classes ?? []),
    ...(classMap.get(node.id) ?? []),
  ].join(" ");
  const commonProps = {
    id: node.attrs?.id,
    className: extraClasses || undefined,
    "data-gs-node": node.id,
  };

  switch (node.type) {
    case "page":
      return (
        <div {...commonProps}>
          {(node.children ?? []).map((child) => (
            <NodeView key={child.id} node={child} ctx={ctx} classMap={classMap} />
          ))}
        </div>
      );
    case "section":
    case "container":
    case "columns":
    case "column":
    case "stack":
    case "grid": {
      const baseClass =
        node.type === "section"
          ? "gs-section"
          : node.type === "container"
            ? "gs-container"
            : node.type === "columns"
              ? "gs-columns"
              : node.type === "grid"
                ? "gs-grid"
                : "";
      return (
        <div
          {...commonProps}
          className={[baseClass, extraClasses].filter(Boolean).join(" ") || undefined}
        >
          {(node.children ?? []).map((child) => (
            <NodeView key={child.id} node={child} ctx={ctx} classMap={classMap} />
          ))}
        </div>
      );
    }
    case "heading": {
      const rawLevel = Number(props.level ?? 2);
      const level = Number.isFinite(rawLevel) ? Math.max(1, Math.min(6, Math.round(rawLevel))) : 2;
      const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return <Tag {...commonProps}>{String(props.text ?? "")}</Tag>;
    }
    case "text":
      return <p {...commonProps}>{String(props.text ?? "")}</p>;
    case "richtext":
      return <p {...commonProps}>{richTextToPlain(props.doc as RichNode | undefined)}</p>;
    case "button":
      return (
        <a
          {...commonProps}
          href={resolveLinkHref(props.link, ctx)}
          className={["gs-btn", extraClasses].filter(Boolean).join(" ")}
        >
          {String(props.label ?? "Button")}
        </a>
      );
    case "list": {
      const items = Array.isArray(props.items) ? props.items.map((x) => String(x)) : [];
      const Tag = props.ordered ? "ol" : "ul";
      return (
        <Tag {...commonProps}>
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </Tag>
      );
    }
    case "accordion":
      return (
        <div {...commonProps} className={["gs-accordion", extraClasses].filter(Boolean).join(" ")}>
          {(node.children ?? []).map((child) => (
            <NodeView key={child.id} node={child} ctx={ctx} classMap={classMap} />
          ))}
        </div>
      );
    case "accordion-item":
      return (
        <div {...commonProps} className={["gs-accordion-item", extraClasses].filter(Boolean).join(" ")}>
          <button type="button" className="gs-accordion-trigger" data-gs-accordion-trigger="" aria-expanded="false">
            <span>{String(props.title ?? "Item")}</span>
          </button>
          <div className="gs-accordion-panel" data-gs-accordion-panel="" hidden>
            <p style={{ margin: 0 }}>{String(props.text ?? "")}</p>
            {(node.children ?? []).map((child) => (
              <NodeView key={child.id} node={child} ctx={ctx} classMap={classMap} />
            ))}
          </div>
        </div>
      );
    case "video": {
      const videoId = typeof props.videoId === "string" ? props.videoId : "";
      const uploaded = videoId && ctx?.getImage ? ctx.getImage(videoId) : null;
      if (uploaded) {
        return (
          <video
            {...commonProps}
            src={uploaded.src}
            controls
            playsInline
            style={{ width: "100%", borderRadius: "var(--s-radius)", maxHeight: 520 }}
          />
        );
      }
      const embed = typeof props.url === "string" ? renderVideoEmbedUrl(props.url) : null;
      if (!embed) return <div {...commonProps} className={["gs-card", extraClasses].filter(Boolean).join(" ")}>Add a video URL or upload a video asset</div>;
      if (embed.kind === "video") {
        return <video {...commonProps} src={embed.url} controls playsInline style={{ width: "100%", borderRadius: "var(--s-radius)" }} />;
      }
      return (
        <iframe
          {...commonProps}
          src={embed.url}
          title={String(props.title ?? "Embedded video")}
          allowFullScreen
          style={{ width: "100%", aspectRatio: "16 / 9", border: 0, borderRadius: "var(--s-radius)" }}
        />
      );
    }
    case "html": {
      const sanitized = sanitizeHtml(String(props.html ?? ""));
      return <div {...commonProps} dangerouslySetInnerHTML={{ __html: sanitized.html }} />;
    }
    case "divider":
      return <hr {...commonProps} />;
    case "spacer":
      return <div {...commonProps} style={{ height: Number(props.height ?? 32) }} />;
    case "image": {
      const id = typeof props.imageId === "string" ? props.imageId : "";
      const img = id && ctx?.getImage ? ctx.getImage(id) : null;
      return img ? (
        <img {...commonProps} src={img.src} width={img.width} height={img.height} loading="lazy" decoding="async" alt={String(props.alt ?? img.alt ?? "")} />
      ) : (
        <div {...commonProps} className={["gs-card", extraClasses].filter(Boolean).join(" ")}>
          Image placeholder
        </div>
      );
    }
    case "smart":
      return (
        <SmartBlock
          type={String(props.kind ?? "text")}
          props={props}
          ctx={ctx}
          nodeId={node.id}
        />
      );
    default:
      return <div {...commonProps} />;
  }
}, (prev, next) => prev.node === next.node && prev.ctx === next.ctx);

export function RenderPage({
  content,
  header,
  footer,
  ctx,
}: {
  content: { blocks: Block[] };
  header?: React.ReactNode;
  footer?: React.ReactNode;
  ctx?: RenderContext;
}) {
  return (
    <div className="gs-page">
      {header}
      <main>
        {(content.blocks ?? []).map((block) => (
          <SmartBlock
            key={block.id}
            type={block.type}
            props={block.props ?? {}}
            ctx={ctx}
            nodeId={block.id}
          />
        ))}
      </main>
      {footer}
    </div>
  );
}

export function RenderPageV5({
  content,
  header,
  footer,
  ctx,
}: {
  content: PageContentV5;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  overlay?: boolean;
  protect?: boolean;
  reportHref?: string;
  ctx?: RenderContext;
}) {
  const compiled = React.useMemo(
    () => compileStyles(content.root, { customCss: content.css }),
    [content.root, content.css],
  );
  return (
    <div className="gs-page">
      {header}
      <main>
        <NodeView node={content.root} ctx={ctx} classMap={compiled.classes} />
      </main>
      {footer}
    </div>
  );
}
