import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DesignPage } from "@/_pages/design";

export const metadata: Metadata = {
  title: "Дизайн-система - Linkbook",
  description: "Токены и базовые компоненты Linkbook",
};

export default function Page() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }
  return <DesignPage />;
}
