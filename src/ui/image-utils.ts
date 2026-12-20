import { MAX_IMAGE_SOURCE } from "../model/workbook-features";

export async function prepareSheetImage(file: File): Promise<string> {
	if (!/^image\/(?:png|jpeg|webp|gif|avif)$/.test(file.type)) throw new Error("Choose a PNG, JPEG, WebP, GIF, or AVIF image.");
	if (file.size > 12_000_000) throw new Error("Choose an image smaller than 12 MB.");
	const image = await createImageBitmap(file);
	try {
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");
		if (!context) throw new Error("This browser could not prepare the image.");
		for (const size of [640, 480, 320, 240, 160, 96]) {
			const scale = Math.min(1, size / Math.max(image.width, image.height));
			canvas.width = Math.max(1, Math.round(image.width * scale));
			canvas.height = Math.max(1, Math.round(image.height * scale));
			context.drawImage(image, 0, 0, canvas.width, canvas.height);
			const url = canvas.toDataURL("image/webp", 0.78);
			if (url.length <= MAX_IMAGE_SOURCE) return url;
		}
		throw new Error("This image could not be compressed. Use a smaller file or an HTTPS image URL.");
	} finally {
		image.close();
	}
}
