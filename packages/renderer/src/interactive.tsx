"use client";

import * as React from "react";

import {
  normalizeShowcaseLayout,
  showcaseInitials,
} from "@get-on/blocks";
import {
  renderCardMeta,
  type ResolvedItem,
  type ResolvedMedia,
  type ResolvedTab,
} from "./card-meta";

export type { ResolvedItem, ResolvedMedia, ResolvedTab };

export function TabbedItemsClient({
  tabs,
  layout,
}: {
  tabs: ResolvedTab[];
  layout?: string;
}) {
  const [activeId, setActiveId] = React.useState(tabs[0]?.id ?? "");
  const current = tabs.find((t) => t.id === activeId) ?? tabs[0];
  if (!current) return null;

  return (
    <div className="gs-tabs-wrap" data-gs-tabs="">
      <div className="gs-tablist" role="tablist" aria-label="Categories">
        {tabs.map((tab, tIdx) => {
          const selected = tab.id === current.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-gs-tab={tab.id}
              data-gs-part={`tab-${tIdx}`}
              className={`gs-tab-btn${selected ? " is-active" : ""}`}
              onClick={() => setActiveId(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {current.intro || current.featuredImage ? (
        <div className="gs-tab-feature">
          {current.featuredImage ? (
            <img
              src={current.featuredImage.src}
              alt={current.featuredImage.alt ?? current.label}
              className="gs-tab-feature-img"
            />
          ) : null}
          {current.intro ? <p className="gs-tab-intro">{current.intro}</p> : null}
        </div>
      ) : null}
      <div className="gs-grid" data-gs-layout={layout || undefined} style={{ marginTop: 18 }}>
        {current.items.map((item, idx) => (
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
    </div>
  );
}

export function PricingToggleClient({
  items,
  layout,
}: {
  items: ResolvedItem[];
  layout?: string;
}) {
  const [annual, setAnnual] = React.useState(false);

  return (
    <div className="gs-billing-wrap" data-gs-billing="">
      <div className="gs-billing-toggle" role="group" aria-label="Billing interval">
        <button
          type="button"
          className={`gs-tab-btn${!annual ? " is-active" : ""}`}
          aria-pressed={!annual}
          data-gs-billing-btn="monthly"
          onClick={() => setAnnual(false)}
        >
          Monthly
        </button>
        <button
          type="button"
          className={`gs-tab-btn${annual ? " is-active" : ""}`}
          aria-pressed={annual}
          data-gs-billing-btn="annual"
          onClick={() => setAnnual(true)}
        >
          Annual (Save 20%)
        </button>
      </div>
      <div className="gs-grid" data-gs-layout={layout || undefined} style={{ marginTop: 22 }}>
        {items.map((item, idx) => {
          const monthly = typeof item.price === "string" ? item.price : "";
          const yearly = typeof item.annualPrice === "string" ? item.annualPrice : monthly;
          const displayItem: ResolvedItem = {
            ...item,
            price: annual ? yearly : monthly,
          };
          return (
            <div
              key={idx}
              className="gs-card"
              data-gs-part={`item-${idx}`}
              data-gs-highlighted={item.highlighted ? "true" : undefined}
            >
              {renderCardMeta(displayItem, idx)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ExpandableCardsClient({
  items,
  layout,
}: {
  items: ResolvedItem[];
  layout?: string;
}) {
  const [openIdx, setOpenIdx] = React.useState<number | null>(0);

  return (
    <div className="gs-grid" data-gs-layout={layout || undefined} style={{ marginTop: 24 }}>
      {items.map((item, idx) => {
        const expanded = openIdx === idx;
        const details = typeof item.details === "string" ? item.details : "";
        return (
          <div
            key={idx}
            className="gs-card gs-card--expandable"
            data-gs-part={`item-${idx}`}
            data-gs-expanded={expanded ? "true" : "false"}
          >
            {renderCardMeta(item, idx)}
            {details ? (
              <div style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="gs-expand-btn"
                  data-gs-expand-trigger=""
                  aria-expanded={expanded}
                  onClick={() => setOpenIdx(expanded ? null : idx)}
                >
                  {expanded ? "Hide details" : "Treatment details"}
                </button>
                {expanded ? (
                  <p className="gs-expand-panel" data-gs-expand-panel="">
                    {details}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function BeforeAfterClient({ items }: { items: ResolvedItem[] }) {
  const [position, setPosition] = React.useState(52);
  const first = items[0];

  return (
    <div style={{ marginTop: 24, display: "grid", gap: 20 }}>
      {first && (typeof first.beforeText === "string" || typeof first.afterText === "string") ? (
        <div className="gs-ba-compare">
          <div className="gs-ba-split">
            <div className="gs-ba-pane">
              <span className="gs-meta-tag">Before</span>
              <p style={{ margin: "6px 0 0" }}>{String(first.beforeText ?? first.text ?? "")}</p>
            </div>
            <div
              className="gs-ba-pane gs-ba-pane--after"
              style={{ opacity: Math.max(0.35, Math.min(1, position / 100)) }}
            >
              <span className="gs-meta-tag">After ({position}%)</span>
              <p style={{ margin: "6px 0 0" }}>{String(first.afterText ?? first.text ?? "")}</p>
            </div>
          </div>
          <label className="gs-ba-range-label">
            <span>Compare stage</span>
            <input
              type="range"
              min={15}
              max={100}
              value={position}
              onChange={(e) => setPosition(Number(e.target.value))}
              className="gs-ba-range"
              aria-label="Compare before and after"
            />
          </label>
        </div>
      ) : null}
      <div className="gs-grid">
        {items.map((item, idx) => (
          <div key={idx} className="gs-card">
            {renderCardMeta(item, idx)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function FaqAccordionClient({ items }: { items: ResolvedItem[] }) {
  const [openIdx, setOpenIdx] = React.useState<number | null>(0);

  return (
    <div className="gs-accordion">
      {items.map((item, idx) => {
        const title = String(item.question ?? item.title ?? item.name ?? `Question ${idx + 1}`);
        const answer = String(item.answer ?? item.text ?? "");
        const expanded = openIdx === idx;
        return (
          <div key={idx} className="gs-accordion-item" data-gs-part={`item-${idx}`}>
            <button
              type="button"
              className="gs-accordion-trigger"
              data-gs-accordion-trigger=""
              aria-expanded={expanded}
              onClick={() => setOpenIdx(expanded ? null : idx)}
            >
              <span>{title}</span>
              <span aria-hidden style={{ opacity: 0.65 }}>
                {expanded ? "−" : "+"}
              </span>
            </button>
            <div className="gs-accordion-panel" data-gs-accordion-panel="" hidden={!expanded}>
              <p style={{ margin: 0 }}>{answer}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function NewsletterClient({
  buttonLabel = "Subscribe",
  placeholder = "you@example.com",
}: {
  buttonLabel?: string;
  placeholder?: string;
}) {
  const [email, setEmail] = React.useState("");
  const [submitted, setSubmitted] = React.useState(false);

  return (
    <form
      className="gs-newsletter-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (email.trim()) setSubmitted(true);
      }}
    >
      <input
        type="email"
        required
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (submitted) setSubmitted(false);
        }}
        placeholder={placeholder}
        className="gs-input"
        aria-label="Email address"
      />
      <button type="submit" className="gs-btn">
        {submitted ? "Joined" : buttonLabel}
      </button>
    </form>
  );
}

export function ContactFormClient({
  showName,
  showPhone,
  phoneRequired,
  submitLabel,
}: {
  showName: boolean;
  showPhone: boolean;
  phoneRequired: boolean;
  submitLabel: string;
}) {
  const [submitted, setSubmitted] = React.useState(false);

  return (
    <form
      className="gs-form"
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
      }}
    >
      {showName ? (
        <div className="gs-field">
          <label>Name</label>
          <input className="gs-input" type="text" name="name" placeholder="Your name" required />
        </div>
      ) : null}
      <div className="gs-field">
        <label>Email</label>
        <input className="gs-input" type="email" name="email" placeholder="you@example.com" required />
      </div>
      {showPhone ? (
        <div className="gs-field">
          <label>Phone</label>
          <input
            className="gs-input"
            type="tel"
            name="phone"
            placeholder="+1 555 000 0000"
            required={phoneRequired}
          />
        </div>
      ) : null}
      <div className="gs-field">
        <label>Message</label>
        <textarea className="gs-textarea" name="message" placeholder="How can we help?" required />
      </div>
      <div>
        <button type="submit" className="gs-btn">
          {submitLabel}
        </button>
      </div>
      {submitted ? (
        <p className="gs-form-status" role="status">
          Preview submission received (live sites deliver messages to your inbox).
        </p>
      ) : null}
    </form>
  );
}

export function SubscribeFormClient({
  showName,
  showEmail,
  showPhone,
  layout,
  design,
  submitLabel,
  successMessage,
  namePlaceholder = "Your name",
  emailPlaceholder = "you@example.com",
  phonePlaceholder = "+1 555 000 0000",
}: {
  showName: boolean;
  showEmail: boolean;
  showPhone: boolean;
  layout: string;
  design: string;
  submitLabel: string;
  successMessage: string;
  namePlaceholder?: string;
  emailPlaceholder?: string;
  phonePlaceholder?: string;
}) {
  const [submitted, setSubmitted] = React.useState(false);
  const effectiveEmail = showEmail || (!showName && !showPhone);

  return (
    <form
      className="gs-subscribe-form"
      data-gs-layout={layout}
      data-gs-design={design}
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
      }}
    >
      <div className="gs-subscribe-fields">
        {showName ? (
          <div className="gs-field">
            <label>Name</label>
            <input
              className="gs-input"
              type="text"
              name="name"
              placeholder={namePlaceholder}
              required
              onChange={() => submitted && setSubmitted(false)}
            />
          </div>
        ) : null}
        {effectiveEmail ? (
          <div className="gs-field">
            <label>Email</label>
            <input
              className="gs-input"
              type="email"
              name="email"
              placeholder={emailPlaceholder}
              required
              onChange={() => submitted && setSubmitted(false)}
            />
          </div>
        ) : null}
        {showPhone ? (
          <div className="gs-field">
            <label>Phone</label>
            <input
              className="gs-input"
              type="tel"
              name="phone"
              placeholder={phonePlaceholder}
              required
              onChange={() => submitted && setSubmitted(false)}
            />
          </div>
        ) : null}
        <div className="gs-subscribe-submit">
          <button type="submit" className="gs-btn">
            {submitLabel}
          </button>
        </div>
      </div>
      {submitted ? (
        <p className="gs-form-status" role="status">
          {successMessage || "You're subscribed! Thanks for joining."} (preview)
        </p>
      ) : null}
    </form>
  );
}

function ShowcaseVisual({
  item,
  index,
  contain = false,
  className = "gs-sc-media",
}: {
  item: ResolvedItem;
  index: number;
  contain?: boolean;
  className?: string;
}) {
  const title = String(item.title ?? item.name ?? `Item ${index + 1}`);
  const category = typeof item.category === "string" ? item.category.trim() : "";
  const badge = typeof item.badge === "string" ? item.badge.trim() : "";
  const indexLabel = String(index + 1).padStart(2, "0");

  return (
    <div className={className} data-gs-contain={contain ? "true" : undefined}>
      {item._img ? (
        <img
          src={item._img.src}
          alt={String(item.alt ?? title ?? item._img.alt ?? "")}
          className={contain ? "gs-sc-img gs-sc-img--contain" : "gs-sc-img"}
        />
      ) : (
        <div className="gs-sc-art" data-gs-tone-idx={index % 4}>
          <span className="gs-sc-art-label">{badge || category || indexLabel}</span>
          <span className="gs-sc-art-mark" aria-hidden>
            {showcaseInitials(title)}
          </span>
        </div>
      )}
    </div>
  );
}

export function ShowcaseClient({
  items,
  layout = "cards-grid",
  showFilters = true,
  showDetails = true,
  columns = "auto",
  aspect = "landscape",
}: {
  items: ResolvedItem[];
  layout?: string;
  showFilters?: boolean;
  showDetails?: boolean;
  columns?: string;
  aspect?: string;
}) {
  const normalizedLayout = normalizeShowcaseLayout(layout);
  const categories = React.useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of items) {
      const cat = typeof item.category === "string" ? item.category.trim() : "";
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    }
    return list;
  }, [items]);

  const [activeCategory, setActiveCategory] = React.useState("All");
  const [spotlightIdx, setSpotlightIdx] = React.useState(0);
  const [expandedIdx, setExpandedIdx] = React.useState<number | null>(null);
  const trackRef = React.useRef<HTMLDivElement>(null);

  const visibleEntries = React.useMemo(() => {
    return items
      .map((item, origIdx) => ({ item, origIdx }))
      .filter(({ item }) => {
        if (activeCategory === "All") return true;
        const cat = typeof item.category === "string" ? item.category.trim() : "";
        return cat === activeCategory;
      });
  }, [items, activeCategory]);

  React.useEffect(() => {
    if (visibleEntries.length === 0) return;
    if (!visibleEntries.some((entry) => entry.origIdx === spotlightIdx)) {
      setSpotlightIdx(visibleEntries[0]!.origIdx);
    }
  }, [visibleEntries, spotlightIdx]);

  function stepCarousel(dir: -1 | 1) {
    const track = trackRef.current;
    if (!track) return;
    const distance = Math.max(280, Math.round(track.clientWidth * 0.78)) * dir;
    track.scrollBy({ left: distance, behavior: "smooth" });
  }

  function renderDetailsDrawer(item: ResolvedItem, origIdx: number) {
    if (!showDetails) return null;
    const details = typeof item.details === "string" ? item.details.trim() : "";
    if (!details) return null;
    const open = expandedIdx === origIdx;
    return (
      <div className="gs-sc-details-wrap">
        <button
          type="button"
          className="gs-sc-details-btn"
          data-gs-sc-expand=""
          aria-expanded={open}
          onClick={() => setExpandedIdx(open ? null : origIdx)}
        >
          {open ? "Hide details" : "Details"}
        </button>
        {open ? (
          <p className="gs-sc-details-panel" data-gs-sc-details="">
            {details}
          </p>
        ) : null}
      </div>
    );
  }

  function renderItemLink(item: ResolvedItem, buttonStyle = false) {
    const label = typeof item.buttonLabel === "string" ? item.buttonLabel.trim() : "";
    if (!label) return null;
    const href = item._href || "#contact";
    return (
      <a
        href={href}
        className={buttonStyle ? (item.highlighted ? "gs-btn" : "gs-btn gs-btn--secondary") : "gs-sc-link"}
      >
        {label}
      </a>
    );
  }

  function renderItemCard(item: ResolvedItem, origIdx: number, variant: string) {
    const title = String(item.title ?? item.name ?? `Item ${origIdx + 1}`);
    const role = typeof item.role === "string" ? item.role.trim() : "";
    const category = typeof item.category === "string" ? item.category.trim() : "";
    const badge = typeof item.badge === "string" ? item.badge.trim() : "";
    const year = typeof item.year === "string" ? item.year.trim() : "";
    const price = typeof item.price === "string" ? item.price.trim() : "";
    const copy =
      typeof item.text === "string" && item.text.trim()
        ? item.text.trim()
        : typeof item.description === "string"
          ? item.description.trim()
          : "";
    const features = Array.isArray(item.features)
      ? item.features.map((f) => String(f).trim()).filter(Boolean)
      : [];
    const metaHeader = [badge, category, year].filter(Boolean).join(" · ");

    if (variant === "overlay-gallery") {
      return (
        <article
          key={origIdx}
          className="gs-sc-overlay-card"
          data-gs-part={`item-${origIdx}`}
          data-gs-category={category || undefined}
          data-gs-highlighted={item.highlighted ? "true" : undefined}
        >
          <ShowcaseVisual item={item} index={origIdx} className="gs-sc-overlay-bg" />
          <div className="gs-sc-overlay-scrim">
            {metaHeader ? <p className="gs-sc-overlay-meta">{metaHeader}</p> : null}
            <div className="gs-sc-overlay-head">
              <h3>{title}</h3>
              {price ? <span className="gs-sc-overlay-price">{price}</span> : null}
            </div>
            {copy ? <p className="gs-sc-overlay-copy">{copy}</p> : null}
            {item.buttonLabel ? (
              <div className="gs-sc-overlay-action">{renderItemLink(item)}</div>
            ) : null}
          </div>
        </article>
      );
    }

    if (variant === "editorial-list") {
      return (
        <article
          key={origIdx}
          className="gs-sc-list-row"
          data-gs-part={`item-${origIdx}`}
          data-gs-category={category || undefined}
          data-gs-highlighted={item.highlighted ? "true" : undefined}
        >
          <span className="gs-sc-index">{String(origIdx + 1).padStart(2, "0")}</span>
          <ShowcaseVisual item={item} index={origIdx} className="gs-sc-list-thumb" />
          <div className="gs-sc-list-main">
            {metaHeader ? <p className="gs-sc-meta">{metaHeader}</p> : null}
            <div className="gs-sc-head">
              <div>
                <h3>{title}</h3>
                {role ? <p className="gs-sc-role">{role}</p> : null}
              </div>
              {price ? <span className="gs-sc-price">{price}</span> : null}
            </div>
            {copy ? <p className="gs-sc-copy">{copy}</p> : null}
            {features.length > 0 ? (
              <p className="gs-sc-inline-specs">{features.join(" · ")}</p>
            ) : null}
            <div className="gs-sc-actions">
              {renderItemLink(item)}
              {renderDetailsDrawer(item, origIdx)}
            </div>
          </div>
        </article>
      );
    }

    if (variant === "directory-table") {
      return (
        <article
          key={origIdx}
          className="gs-sc-dir-row"
          data-gs-part={`item-${origIdx}`}
          data-gs-category={category || undefined}
          data-gs-highlighted={item.highlighted ? "true" : undefined}
        >
          <div className="gs-sc-dir-primary">
            <ShowcaseVisual item={item} index={origIdx} contain className="gs-sc-dir-thumb" />
            <div className="gs-sc-dir-title-wrap">
              <h3>{title}</h3>
              {copy ? <p className="gs-sc-dir-copy">{copy}</p> : null}
            </div>
          </div>
          <div className="gs-sc-dir-cell" data-label="Category">
            {category || "—"}
          </div>
          <div className="gs-sc-dir-cell" data-label="Stage / Role">
            {[role, badge, year].filter(Boolean).join(" · ") || "—"}
          </div>
          <div className="gs-sc-dir-cell gs-sc-price" data-label="Metric / Rate">
            {price || "—"}
          </div>
          <div className="gs-sc-dir-action">
            {renderItemLink(item)}
          </div>
        </article>
      );
    }

    if (variant === "logo-wall") {
      return (
        <article
          key={origIdx}
          className="gs-sc-logo-card"
          data-gs-part={`item-${origIdx}`}
          data-gs-category={category || undefined}
          data-gs-highlighted={item.highlighted ? "true" : undefined}
        >
          <ShowcaseVisual item={item} index={origIdx} contain className="gs-sc-logo-frame" />
          <div className="gs-sc-logo-body">
            {metaHeader ? <p className="gs-sc-meta">{metaHeader}</p> : null}
            <div className="gs-sc-head">
              <h3>{title}</h3>
              {price ? <span className="gs-sc-price">{price}</span> : null}
            </div>
            {role ? <p className="gs-sc-role">{role}</p> : null}
            {copy ? <p className="gs-sc-copy">{copy}</p> : null}
            <div className="gs-sc-actions">
              {renderItemLink(item)}
              {renderDetailsDrawer(item, origIdx)}
            </div>
          </div>
        </article>
      );
    }

    if (variant === "alternating-rows") {
      const reversed = origIdx % 2 === 1;
      return (
        <article
          key={origIdx}
          className="gs-sc-alt-row"
          data-gs-part={`item-${origIdx}`}
          data-gs-category={category || undefined}
          data-gs-reverse={reversed ? "true" : undefined}
          data-gs-highlighted={item.highlighted ? "true" : undefined}
        >
          <ShowcaseVisual item={item} index={origIdx} className="gs-sc-alt-media" />
          <div className="gs-sc-alt-body">
            {metaHeader ? <p className="gs-sc-meta">{metaHeader}</p> : null}
            <div className="gs-sc-head">
              <div>
                <h3>{title}</h3>
                {role ? <p className="gs-sc-role">{role}</p> : null}
              </div>
              {price ? <span className="gs-sc-price">{price}</span> : null}
            </div>
            {copy ? <p className="gs-sc-copy">{copy}</p> : null}
            {features.length > 0 ? (
              <ul className="gs-sc-features">
                {features.map((feat, fIdx) => (
                  <li key={fIdx}>{feat}</li>
                ))}
              </ul>
            ) : null}
            <div className="gs-sc-actions">
              {renderItemLink(item, true)}
              {renderDetailsDrawer(item, origIdx)}
            </div>
          </div>
        </article>
      );
    }

    if (variant === "timeline-milestones") {
      return (
        <article
          key={origIdx}
          className="gs-sc-timeline-item"
          data-gs-part={`item-${origIdx}`}
          data-gs-category={category || undefined}
          data-gs-highlighted={item.highlighted ? "true" : undefined}
        >
          <div className="gs-sc-timeline-marker" aria-hidden>
            <span>{year || String(origIdx + 1).padStart(2, "0")}</span>
          </div>
          <div className="gs-sc-timeline-card">
            {metaHeader ? <p className="gs-sc-meta">{metaHeader}</p> : null}
            <div className="gs-sc-head">
              <div>
                <h3>{title}</h3>
                {role ? <p className="gs-sc-role">{role}</p> : null}
              </div>
              {price ? <span className="gs-sc-price">{price}</span> : null}
            </div>
            {copy ? <p className="gs-sc-copy">{copy}</p> : null}
            {features.length > 0 ? (
              <ul className="gs-sc-features">
                {features.map((feat, fIdx) => (
                  <li key={fIdx}>{feat}</li>
                ))}
              </ul>
            ) : null}
            <div className="gs-sc-actions">
              {renderItemLink(item)}
              {renderDetailsDrawer(item, origIdx)}
            </div>
          </div>
        </article>
      );
    }

    if (variant === "comparison-tiers") {
      return (
        <article
          key={origIdx}
          className="gs-sc-tier-card"
          data-gs-part={`item-${origIdx}`}
          data-gs-category={category || undefined}
          data-gs-highlighted={item.highlighted ? "true" : undefined}
        >
          <div className="gs-sc-tier-top">
            {metaHeader ? <p className="gs-sc-meta">{metaHeader}</p> : null}
            <h3>{title}</h3>
            {role ? <p className="gs-sc-role">{role}</p> : null}
            {price ? <p className="gs-sc-tier-price">{price}</p> : null}
            {copy ? <p className="gs-sc-copy">{copy}</p> : null}
          </div>
          {features.length > 0 ? (
            <ul className="gs-sc-features gs-sc-features--check">
              {features.map((feat, fIdx) => (
                <li key={fIdx}>{feat}</li>
              ))}
            </ul>
          ) : null}
          <div className="gs-sc-tier-foot">
            {renderDetailsDrawer(item, origIdx)}
            {renderItemLink(item, true)}
          </div>
        </article>
      );
    }

    const cardClass =
      variant === "bento" && origIdx === visibleEntries[0]?.origIdx
        ? "gs-sc-card gs-sc-bento-lead"
        : variant === "masonry"
          ? `gs-sc-card gs-sc-masonry-card gs-sc-masonry-card--${origIdx % 3}`
          : "gs-sc-card";

    return (
      <article
        key={origIdx}
        className={cardClass}
        data-gs-part={`item-${origIdx}`}
        data-gs-category={category || undefined}
        data-gs-highlighted={item.highlighted ? "true" : undefined}
      >
        <ShowcaseVisual item={item} index={origIdx} />
        <div className="gs-sc-card-body">
          {metaHeader ? <p className="gs-sc-meta">{metaHeader}</p> : null}
          <div className="gs-sc-head">
            <div>
              <h3>{title}</h3>
              {role ? <p className="gs-sc-role">{role}</p> : null}
            </div>
            {price ? <span className="gs-sc-price">{price}</span> : null}
          </div>
          {copy ? <p className="gs-sc-copy">{copy}</p> : null}
          {features.length > 0 ? (
            <ul className="gs-sc-features">
              {features.map((feat, fIdx) => (
                <li key={fIdx}>{feat}</li>
              ))}
            </ul>
          ) : null}
          <div className="gs-sc-actions">
            {renderItemLink(item)}
            {renderDetailsDrawer(item, origIdx)}
          </div>
        </div>
      </article>
    );
  }

  const spotlightEntry =
    visibleEntries.find((entry) => entry.origIdx === spotlightIdx) ?? visibleEntries[0];

  return (
    <div
      className="gs-sc-wrap"
      data-gs-showcase=""
      data-gs-sc-layout={normalizedLayout}
      data-gs-cols={columns}
      data-gs-aspect={aspect}
    >
      {showFilters && categories.length >= 2 ? (
        <div className="gs-sc-filters" role="tablist" aria-label="Filter items">
          {["All", ...categories].map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                data-gs-sc-filter={cat}
                className={`gs-sc-filter-btn${active ? " is-active" : ""}`}
                onClick={() => setActiveCategory(cat)}
              >
                {cat}
              </button>
            );
          })}
        </div>
      ) : null}

      {normalizedLayout === "carousel-strip" ? (
        <div className="gs-sc-carousel-wrap">
          <div className="gs-sc-carousel-controls">
            <span className="gs-sc-carousel-count">
              {visibleEntries.length} {visibleEntries.length === 1 ? "item" : "items"}
            </span>
            <div className="gs-sc-carousel-btns">
              <button
                type="button"
                className="gs-sc-arrow-btn"
                data-gs-sc-prev=""
                aria-label="Scroll previous"
                onClick={() => stepCarousel(-1)}
              >
                ←
              </button>
              <button
                type="button"
                className="gs-sc-arrow-btn"
                data-gs-sc-next=""
                aria-label="Scroll next"
                onClick={() => stepCarousel(1)}
              >
                →
              </button>
            </div>
          </div>
          <div ref={trackRef} className="gs-sc-carousel-track" data-gs-sc-track="">
            {visibleEntries.map(({ item, origIdx }) =>
              renderItemCard(item, origIdx, "carousel-strip"),
            )}
          </div>
        </div>
      ) : normalizedLayout === "split-spotlight" && spotlightEntry ? (
        <div className="gs-sc-spotlight">
          <div className="gs-sc-spot-nav" role="tablist" aria-label="Select item to inspect">
            {visibleEntries.map(({ item, origIdx }) => {
              const selected = origIdx === spotlightEntry.origIdx;
              const title = String(item.title ?? item.name ?? `Item ${origIdx + 1}`);
              const sub = [item.category, item.year, item.price]
                .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
                .join(" · ");
              return (
                <button
                  key={origIdx}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-gs-sc-spot-btn={String(origIdx)}
                  data-gs-part={`item-${origIdx}`}
                  className={`gs-sc-spot-btn${selected ? " is-active" : ""}`}
                  onClick={() => setSpotlightIdx(origIdx)}
                >
                  <span className="gs-sc-index">{String(origIdx + 1).padStart(2, "0")}</span>
                  <span className="gs-sc-spot-btn-text">
                    <strong>{title}</strong>
                    {sub ? <small>{sub}</small> : null}
                  </span>
                </button>
              );
            })}
          </div>
          <div
            className="gs-sc-spot-stage"
            data-gs-sc-spot-panel={String(spotlightEntry.origIdx)}
            data-gs-part={`item-${spotlightEntry.origIdx}`}
          >
            <ShowcaseVisual
              item={spotlightEntry.item}
              index={spotlightEntry.origIdx}
              className="gs-sc-spot-media"
            />
            <div className="gs-sc-spot-body">
              <p className="gs-sc-meta">
                {[
                  spotlightEntry.item.badge,
                  spotlightEntry.item.category,
                  spotlightEntry.item.year,
                ]
                  .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
                  .join(" · ")}
              </p>
              <div className="gs-sc-head">
                <div>
                  <h3>
                    {String(
                      spotlightEntry.item.title ??
                        spotlightEntry.item.name ??
                        `Item ${spotlightEntry.origIdx + 1}`,
                    )}
                  </h3>
                  {typeof spotlightEntry.item.role === "string" &&
                  spotlightEntry.item.role.trim() ? (
                    <p className="gs-sc-role">{spotlightEntry.item.role.trim()}</p>
                  ) : null}
                </div>
                {typeof spotlightEntry.item.price === "string" &&
                spotlightEntry.item.price.trim() ? (
                  <span className="gs-sc-price">{spotlightEntry.item.price.trim()}</span>
                ) : null}
              </div>
              {typeof spotlightEntry.item.text === "string" &&
              spotlightEntry.item.text.trim() ? (
                <p className="gs-sc-copy">{spotlightEntry.item.text.trim()}</p>
              ) : null}
              {typeof spotlightEntry.item.details === "string" &&
              spotlightEntry.item.details.trim() ? (
                <p className="gs-sc-spot-details">{spotlightEntry.item.details.trim()}</p>
              ) : null}
              {Array.isArray(spotlightEntry.item.features) &&
              spotlightEntry.item.features.length > 0 ? (
                <ul className="gs-sc-features gs-sc-features--check">
                  {spotlightEntry.item.features
                    .map((f) => String(f).trim())
                    .filter(Boolean)
                    .map((feat, fIdx) => (
                      <li key={fIdx}>{feat}</li>
                    ))}
                </ul>
              ) : null}
              {spotlightEntry.item.buttonLabel ? (
                <div className="gs-sc-actions">
                  {renderItemLink(spotlightEntry.item, true)}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : normalizedLayout === "directory-table" ? (
        <div className="gs-sc-directory">
          <div className="gs-sc-dir-header" aria-hidden>
            <span>Name</span>
            <span>Category</span>
            <span>Stage / Role</span>
            <span>Metric / Rate</span>
            <span>Link</span>
          </div>
          {visibleEntries.map(({ item, origIdx }) =>
            renderItemCard(item, origIdx, "directory-table"),
          )}
        </div>
      ) : (
        <div className={`gs-sc-container gs-sc-container--${normalizedLayout}`}>
          {visibleEntries.map(({ item, origIdx }) =>
            renderItemCard(item, origIdx, normalizedLayout),
          )}
        </div>
      )}
    </div>
  );
}
