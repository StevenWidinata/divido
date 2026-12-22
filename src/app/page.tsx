import { DividoApp } from "@/components/divido-app";

export default function Home() {
  // Read at build time: adding the key needs a redeploy anyway.
  return <DividoApp aiScan={Boolean(process.env.ANTHROPIC_API_KEY)} />;
}
