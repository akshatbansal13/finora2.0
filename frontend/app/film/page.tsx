import type { Metadata } from "next";
import ProductFilm from "@/components/cinema/ProductFilm";

export const metadata: Metadata = { title: "Finora in one minute" };

export default function FilmPage() {
  return <ProductFilm />;
}
