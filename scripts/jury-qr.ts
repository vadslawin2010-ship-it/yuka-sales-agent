// QR code for the jury: npx tsx scripts/jury-qr.ts → public/jury-qr.svg, brand/jury-qr.png
import QRCode from "qrcode";
const url = process.env.JURY_URL ?? "https://t.me/rilkaai_bot?start=jury";
const opts = { errorCorrectionLevel: "M" as const, margin: 2, color: { dark: "#0A2540", light: "#FFFFFF" } };
await QRCode.toFile("public/jury-qr.svg", url, { ...opts, type: "svg" });
await QRCode.toFile("brand/jury-qr.png", url, { ...opts, width: 1200 });
console.log("ok:", url);
