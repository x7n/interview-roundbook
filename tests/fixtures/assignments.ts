import PDFDocument from "pdfkit";
export const source = `# Sam Lee
sam@example.org | +44 20 7946 0123 | London, UK
## Work Experience
### Amazon | Seattle, WA | 2017 - Present
Full-time · 8 yrs
#### Senior Software Development Engineer | 2021 - Present
##### Payments Team | Jan 2023 - Present
- Built settlement APIs.
- Cut retries by 35%.
##### Identity Team | 2021 - Dec 2022
- Moved authentication.
### Amazon
#### Software Development Engineer II | Search Team | Austin, TX | 2019 - 2021
- Indexed listings.
Amazon Software Development Engineer II Catalog Team Boston, MA 2017 - 2019
- Validated feeds.
### Amazon Web Services | Cloud Engineer | Compute Team | Remote | 2015 - 2017
- Deployed clusters.
## Skills
Go, SQL`;

export async function pdf(text: string) {
  const doc = new PDFDocument();
  const chunks: Buffer[] = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const bytes = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(10);
  for (const line of text.split("\n")) doc.text(line.replace(/^#+ /, ""));
  doc.end();
  return bytes;
}
