"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import type { SupportingColor } from "@/types";
import { createListing } from "@/app/actions/posts";
import { attempt } from "@/lib/attempt";
import { FILL } from "@/lib/colors";
import { tapPress, transitionFast } from "@/lib/motion";
import ListingImageUploader from "@/components/ListingImageUploader";
import ConditionSelect from "@/components/ConditionSelect";
import MeetupSpots from "@/components/MeetupSpots";

/** Category allowlists mirror create_post (migration 025) exactly. */
const CATEGORIES: Record<"shop" | "thrift", string[]> = {
  shop: [
    "ceramics", "apparel", "prints", "stickers", "jewelry", "plants", "flowers",
    "candles", "fiber", "art", "food", "service", "other",
  ],
  thrift: [
    "furniture", "electronics", "gaming", "textbooks", "clothing", "kitchen", "decor",
    "posters", "bikes", "outdoor gear", "tickets", "other",
  ],
};
const COLORS: SupportingColor[] = ["gold", "live-green", "link-blue", "tomato", "grape"];

const inputClass =
  "w-full rounded-btn border-2 border-ink bg-cream px-3 py-2 text-body text-ink placeholder:text-text-faint focus:outline-none focus:bg-card";

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-meta font-semibold text-ink">{label}</span>
      {children}
      {error && <span role="alert" className="text-meta font-semibold text-tomato">{error}</span>}
    </label>
  );
}

/** "$1,200" → 120000. NaN for anything that isn't a plain dollar amount, so a
 *  typo is caught instead of silently posting at the wrong price. */
function toCents(input: string): number {
  const clean = input.replace(/[$,\s]/g, "");
  return /^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(clean) ? Math.round(parseFloat(clean) * 100) : NaN;
}

/**
 * Listing form for /sell. Thrift is the quick path: photo, price, name, post,
 * with everything else optional behind "Add details". Shop asks for it all.
 * Client-side validation mirrors create_post for fast feedback, but the RPC
 * remains the enforcement — every rule here is re-checked server-side.
 */
export default function SellForm({ type }: { type: "shop" | "thrift" }) {
  const router = useRouter();
  const cats = CATEGORIES[type];
  const descMax = type === "shop" ? 600 : 280;
  const maxImages = type === "shop" ? 3 : 1;

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState(""); // never picked for the seller
  const [location, setLocation] = useState("");
  const [bannerColor, setBannerColor] = useState<SupportingColor>("gold");
  const [images, setImages] = useState<string[]>([]);
  const [condition, setCondition] = useState("");
  // groups this draft's uploaded photos under one Storage folder
  const [token] = useState(() => crypto.randomUUID());
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, startT] = useTransition();

  const quick = type === "thrift";
  const priceCents = toCents(price);

  /** Set a field and drop its error, so a fixed field stops reading as wrong. */
  const edit = (field: string, set: (v: string) => void) => (v: string) => {
    set(v);
    setFieldErr((prev) => ({ ...prev, [field]: "" }));
  };

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};
    const t = title.trim();
    if (t.length < 2 || t.length > 80) e.title = `${quick ? "Name" : "Title"} must be 2–80 characters.`;
    const d = description.trim();
    if ((!quick || d) && (d.length < 3 || d.length > descMax)) e.description = `Description must be 3–${descMax} characters.`;
    if (!Number.isFinite(priceCents) || priceCents < 1 || priceCents > 1_000_000) {
      e.price = "Price must be between $0.01 and $10,000.";
    }
    if (!quick && !category) e.category = "Pick a category.";
    const l = location.trim();
    if ((!quick || l) && (l.length < 2 || l.length > 60)) e.location = "Location must be 2–60 characters.";
    return e;
  }

  const submit = () => {
    setError(null);
    const e = validate();
    setFieldErr(e);
    if (Object.keys(e).length > 0) {
      if (e.description || e.location) setShowDetails(true);
      return;
    }

    startT(async () => {
      const result = await attempt(() => createListing({
        type,
        title: title.trim(),
        description: description.trim(),
        priceCents,
        category: category || null,
        location: location.trim() || null,
        bannerColor,
        imageUrls: images,
        condition: quick ? condition || null : null,
      }));
      if (!result.ok) {
        if (result.reason === "auth_required") {
          router.push("/login?next=/sell");
          return;
        }
        setError(result.message ?? "Something went wrong.");
        return;
      }
      router.push("/"); // newest first, so the new listing is at the top
    });
  };

  const photoField = (
    <ListingImageUploader
      max={maxImages}
      token={token}
      value={images}
      onChange={setImages}
      onBusyChange={setUploading}
    />
  );

  const titleField = (
    <Field label={quick ? "Name" : "Title"} error={fieldErr.title}>
      <input
        className={inputClass}
        value={title}
        maxLength={80}
        onChange={(e) => edit("title", setTitle)(e.target.value)}
        placeholder={quick ? "e.g. Mini fridge" : "e.g. Hand-thrown ceramic mugs"}
      />
    </Field>
  );

  const priceField = (
    <Field label="Price (USD)" error={fieldErr.price}>
      <div className="flex items-center gap-2 rounded-btn border-2 border-ink bg-cream px-3 focus-within:bg-card">
        <span className="text-body font-semibold text-text-secondary">$</span>
        <input
          className="w-full bg-transparent py-2 text-body text-ink placeholder:text-text-faint focus:outline-none"
          value={price}
          onChange={(e) => edit("price", setPrice)(e.target.value)}
          inputMode="decimal"
          placeholder={quick ? "40" : "18.00"}
        />
      </div>
    </Field>
  );

  const descriptionField = (
    <label className="flex flex-col gap-1">
      <span className="flex items-center justify-between text-meta font-semibold text-ink">
        Description
        <span className="font-normal text-text-faint">
          {description.length}/{descMax}
        </span>
      </span>
      <textarea
        className={inputClass}
        value={description}
        rows={quick ? 3 : 4}
        maxLength={descMax}
        onChange={(e) => edit("description", setDescription)(e.target.value)}
        placeholder="What is it, condition, anything a buyer should know."
      />
      {fieldErr.description && (
        <span className="text-meta font-semibold text-tomato">{fieldErr.description}</span>
      )}
    </label>
  );

  const categoryField = (
    <Field label="Category" error={fieldErr.category}>
      <select
        className={`${inputClass} cursor-pointer`}
        value={category}
        onChange={(e) => edit("category", setCategory)(e.target.value)}
      >
        <option value="">{quick ? "No category" : "Pick a category"}</option>
        {cats.map((c) => (
          <option key={c} value={c}>
            {c[0].toUpperCase() + c.slice(1)}
          </option>
        ))}
      </select>
    </Field>
  );

  const locationField = (
    <div className="flex flex-col gap-2">
      <Field label={quick ? "Pickup location" : "Pickup / location"} error={fieldErr.location}>
        <input
          className={inputClass}
          value={location}
          maxLength={60}
          onChange={(e) => edit("location", setLocation)(e.target.value)}
          placeholder="e.g. McHenry Library"
        />
      </Field>
      <MeetupSpots picked={location} onPick={edit("location", setLocation)} />
    </div>
  );

  const colorField = (
    <div className="flex flex-col gap-1">
      <span className="text-meta font-semibold text-ink">Card color</span>
      <div className="flex items-center gap-2">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            aria-pressed={bannerColor === c}
            onClick={() => setBannerColor(c)}
            className={`h-9 w-9 rounded-chip border-2 ${FILL[c]} ${
              bannerColor === c ? "border-ink ring-2 ring-ink ring-offset-2 ring-offset-paper" : "border-ink/40"
            }`}
          />
        ))}
      </div>
    </div>
  );

  return (
    <form
      className="mt-6 flex flex-col gap-4"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      {photoField}

      {quick ? (
        <>
          {priceField}
          {titleField}

          <button
            type="button"
            aria-expanded={showDetails}
            onClick={() => setShowDetails((open) => !open)}
            className="flex min-h-11 items-center justify-between text-left text-meta font-semibold text-text-secondary hover:text-ink"
          >
            Add details (optional)
            <ChevronDown
              size={18}
              className={`transition-transform ${showDetails ? "rotate-180" : ""}`}
            />
          </button>

          {showDetails && (
            <div className="flex flex-col gap-4">
              {descriptionField}
              <ConditionSelect value={condition} onChange={setCondition} />
              {categoryField}
              {locationField}
            </div>
          )}
        </>
      ) : (
        <>
          {titleField}
          {descriptionField}
          <div className="grid gap-4 sm:grid-cols-2">
            {priceField}
            {categoryField}
          </div>
          {locationField}
          {colorField}
        </>
      )}

      {error && (
        <p role="alert" className="rounded-chip border-2 border-ink bg-tomato px-3 py-2 text-meta font-semibold text-white">
          {error}
        </p>
      )}

      <motion.button
        type="submit"
        disabled={busy || uploading}
        whileTap={tapPress}
        transition={transitionFast}
        className="mt-1 rounded-btn border-2 border-ink bg-gold px-4 py-2.5 font-sans text-body font-semibold text-ink shadow-resting transition-shadow hover:shadow-elevated hover:bg-gold-hover active:bg-gold-active disabled:opacity-60"
      >
        {uploading ? "Adding photo…" : busy ? "Posting…" : quick ? "Post" : "Post to Marketplace"}
      </motion.button>
    </form>
  );
}
