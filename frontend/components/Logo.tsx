import Link from "next/link";

/** The name, linked to the home page. */
export default function Logo() {
  return <Link href="/" className="w-fit rounded-md text-3xl font-bold leading-9 lg:text-4xl lg:leading-9 tracking-[-0.035em]">Finora</Link>;
}
