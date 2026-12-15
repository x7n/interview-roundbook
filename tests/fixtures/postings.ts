// Response shapes recorded from each public API on 2026-12-14. Field names,
// nesting, escaping and ID formats are as received; employer names and posting
// text are replaced, because the real text belongs to the employers.

const BACKEND_HTML =
  "&lt;div class=&quot;content-intro&quot;&gt;&lt;p&gt;Alder Labs runs order systems for small shops.&lt;/p&gt;&lt;/div&gt;" +
  "&lt;h3&gt;What you&amp;rsquo;ll do&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Own the delivery pipeline end to end&lt;/li&gt;&lt;li&gt;Share your on-call experience with newer engineers&lt;/li&gt;&lt;/ul&gt;" +
  "&lt;h3&gt;What you&amp;rsquo;ll bring&lt;/h3&gt;&lt;ul&gt;" +
  "&lt;li&gt;Experience building reliable delivery between services, including retries&lt;/li&gt;" +
  "&lt;li&gt;Experience with monitoring and alerts&lt;/li&gt;" +
  "&lt;li&gt;A record of mentoring other engineers&lt;/li&gt;&lt;/ul&gt;";

export const greenhouseJob = {
  absolute_url: "https://job-boards.greenhouse.io/alderlabs/jobs/8955474002?gh_src=abc123",
  internal_job_id: 6589393002,
  location: { name: "Remote, United States" },
  metadata: [],
  id: 8955474002,
  updated_at: "2026-12-14T05:55:51-05:00",
  requisition_id: "7468",
  title: "Senior Backend Engineer",
  company_name: "Alder Labs",
  first_published: "2026-12-08T19:03:42-05:00",
  language: "en",
  application_deadline: null,
};
export const greenhouseOther = { ...greenhouseJob, id: 8955474003, title: "Account Executive", absolute_url: "https://job-boards.greenhouse.io/alderlabs/jobs/8955474003" };
export const greenhouseDetail = { ...greenhouseJob, content: BACKEND_HTML, departments: [], offices: [] };

export const leverJob = {
  additional: "",
  additionalPlain: "We reply to every application.",
  categories: { commitment: "Regular Full Time (Salary)", department: "Engineering", location: "Portland, Oregon", team: "Core", allLocations: ["Portland, Oregon", "Seattle, Washington"] },
  createdAt: 1788199939703,
  descriptionPlain: "Finch Works plans delivery routes.\n \nYou will join a team of five.",
  id: "ad208490-4052-4f91-a57e-433f2d1e484b",
  lists: [{ text: "Skill set:", content: "\n<li>3+ years of backend experience</li>\n<li>Comfortable with PostgreSQL</li>" }],
  text: "Back-end Developer",
  country: "US",
  workplaceType: "hybrid",
  hostedUrl: "https://jobs.lever.co/finchworks/ad208490-4052-4f91-a57e-433f2d1e484b",
  applyUrl: "https://jobs.lever.co/finchworks/ad208490-4052-4f91-a57e-433f2d1e484b/apply",
};

export const ashbyJob = {
  id: "7458d4e9-da2e-47bd-98cb-adfda43d42b2",
  title: "Data Engineer - EU",
  department: "Engineering",
  employmentType: "FullTime",
  location: "Remote - European Union",
  secondaryLocations: [{ location: "Spain", address: { postalAddress: { addressCountry: "Spain" } } }],
  publishedAt: "2024-03-04T14:29:08.532+00:00",
  isListed: true,
  isRemote: true,
  workplaceType: "Remote",
  jobUrl: "https://jobs.ashbyhq.com/reedhealth/7458d4e9-da2e-47bd-98cb-adfda43d42b2",
  applyUrl: "https://jobs.ashbyhq.com/reedhealth/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application",
  descriptionHtml: "<p>Reed Health</p>",
  descriptionPlain:
    "Reed Health keeps clinic records in step.\n\nINTERVIEW PROCESS\n\nWe want you to show your best work. The steps are, in order: \n\n" +
    " 1. Intro Call (30m) - Talk through the role and your questions.\n\n 2. Data Modeling Exercise (1h) - Shape a small set of clinic events.\n\n" +
    " 3. Technical Deep Dive (1h) - Walk us through a pipeline you own.\n\n 4. Team Interview (45m) - Meet two future colleagues.\n\nBENEFITS\n\n - Paid leave\n\n - Equipment budget",
};

export const arbeitnowPage = (jobs: object[]) => ({ data: jobs, links: { next: null }, meta: { current_page: 1, per_page: 300 } });
export const himalayasPage = {
  comments: "Search results come 20 to a page.",
  updatedAt: 1797181192,
  offset: 0,
  limit: 20,
  totalCount: 1,
  jobs: [{
    title: "Senior Back-end Developer",
    excerpt: "Vale Studio",
    companyName: "Vale Studio",
    companySlug: "vale-studio",
    employmentType: "Full Time",
    locationRestrictions: ["Canada", "United States"],
    categories: ["Backend-Engineer"],
    description: "<p>Vale Studio builds tools for print shops.</p>",
    pubDate: 1795719509,
    expiryDate: 1797702880,
    applicationLink: "https://himalayas.app/companies/vale-studio/jobs/senior-back-end-developer?utm_source=api",
    guid: "https://himalayas.app/companies/vale-studio/jobs/senior-back-end-developer",
  }],
};
export const jobicyPage = { apiVersion: "2.4.1", jobCount: 0, jobs: [], statusCode: 200, success: true };

export const jobPage = (title: string) => `<!doctype html><html><head><script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Harbor Data"},{"@type":"JobPosting","title":"${title}",
"hiringOrganization":{"@type":"Organization","name":"Harbor Data"},"datePosted":"2026-12-01",
"jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Boston","addressRegion":"MA","addressCountry":"US"}},
"description":"<p>Keep the platform running.</p><ul><li>Five years with Linux</li></ul>"}]}</script></head><body></body></html>`;
