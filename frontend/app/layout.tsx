import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { Inter, Newsreader } from "next/font/google";

// Interface and body. Variable, with the optical-size axis so 12px labels and
// 28px headings are each drawn for their size.
const sans = Inter({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-inter",
  display: "swap",
});
// Headlines and statements. Variable weight and optical size, with true italics.
const serif = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
  variable: "--font-newsreader",
  display: "swap",
});

export const metadata: Metadata = {
  title: "folio. — Don't just learn. Understand.",
  description:
    "Your course material, notes, practice and applications in one workspace, with answers that cite the page they came from.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#172F2C" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1211" },
  ],
};

// Applies the saved theme before first paint so the page never flashes light.
const themeScript = `try{var t=localStorage.getItem("folio-theme")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en-ZA"
      className={`${sans.variable} ${GeistMono.variable} ${serif.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
