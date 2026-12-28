"use client";

import { useState } from "react";
import SellForm from "@/components/SellForm";

const COPY = {
  thrift: {
    title: "Sell something",
    sub: "Photo, price, name, post. It stays up for 21 days or until you mark it sold.",
    switchLead: "Make or sell something regularly?",
    switchLabel: "Open a storefront listing",
  },
  shop: {
    title: "Storefront listing",
    sub: "It stays up while you keep selling it. Buyers can review you, and good reviews can boost your ranking.",
    switchLead: "Just selling one thing?",
    switchLabel: "Post it in Thrift",
  },
} as const;

/** Secondhand (thrift) is the default; a storefront listing is one tap away. */
export default function SellPage() {
  const [type, setType] = useState<"shop" | "thrift">("thrift");
  const copy = COPY[type];

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-6 py-8 sm:py-12">
      <h1 className="font-display text-display text-ink">{copy.title}</h1>
      <p className="mt-1 text-body text-text-secondary">{copy.sub}</p>

      <SellForm key={type} type={type} />

      <p className="mt-6 text-meta text-text-secondary">
        {copy.switchLead}{" "}
        <button
          type="button"
          onClick={() => {
            setType(type === "thrift" ? "shop" : "thrift");
            window.scrollTo(0, 0);
          }}
          className="py-2 font-semibold text-link-blue hover:underline"
        >
          {copy.switchLabel}
        </button>
      </p>
    </main>
  );
}
