# US tech employer directory

[The snapshot](ui/src/us-tech.json) ranks 1,000 employers by active participants in their largest reported US 401(k) plan. This is a workforce proxy. I found no consistent public US employee count covering both private and public tech employers. The app previously had 30 board names plus eight handpicked names and no company-size ranking.

## Source and snapshot

Downloaded December 20, 2026 from the US Department of Labor's [EBSA Form 5500 datasets](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/public-disclosure/foia/form-5500-datasets). The [2025 Latest archive](https://askebsa.dol.gov/FOIA%20Files/2025/Latest/F_5500_2025_Latest.zip) contained a CSV dated November 25, 2026. Its ZIP SHA-256 was `8ea27104ea504e12f66f56eb2f67fdd93a543e2e85d7719f2e9d2abbba7a2d2d`. EBSA refreshes the file, so subsequent downloads may differ. See the [2025 instructions](https://www.dol.gov/sites/dolgov/files/EBSA/employers-and-advisers/plan-administration-and-compliance/reporting-and-filing/form-5500/2025-instructions.pdf) for plan features, participants and business codes.

## Selection

1. Keep rows where `FORM_PLAN_YEAR_BEGIN_DATE` starts with 2025 and `TYPE_PENSION_BNFT_CODE` contains 2J (401(k)). Group by `SPONS_DFE_EIN` as text. Keep the highest positive `TOT_ACTIVE_PARTCP_CNT` per sponsor, first occurrence on ties. Taking a maximum avoids double counting employees eligible for several plans.
2. Keep single-employer filings (`TYPE_PLAN_ENTITY_CD` 2). Screen `BUSINESS_CODE` for computers, communications equipment, audio/video equipment and electronic components (3341–3344 prefixes), software (511210), telecommunications (517000), hosting and processing (518210), information services (519100) and computer services (54151 prefix).
3. Review sponsor names. Among 1,016 screened sponsors at or above 417 participants, omit 54 for overlapping operations (e.g. TSMC Washington), non-tech or ambiguous activities, nonprofits or incomplete identifiers. Include 39 individually identified tech employers filed under other codes, including Amazon, Intuit and OpenAI. This judgment extends coverage to online platforms, fintech, IT consulting and advanced hardware. The lists below freeze these decisions for auditing.
4. Sort descending by active count, then descending by code and raw sponsor name. Take the first 1,000. Cerebras Systems and Employ made the cutoff of 417. Alaska Communications Systems Holdings lost the tie. The snapshot retains each sponsor's filing name, EIN, code and active count for verification. Display names and selected aliases are editorial.

## Interpretation and app behavior

Eligibility can include employees who do not contribute and exclude contractors or other workers. These US plans indicate a US presence, regardless of headquarters. They can cover multiple subsidiaries or unrelated job types, including Amazon's retail and warehouse employees. Companies with multiple plans can be understated. Employers using pooled plans, other benefits, late filings or unexpected industry codes can be missed. Sponsor-level deduplication does not establish common ownership. Separate operating brands can appear independently. This is a ranked sample of reporting employers, with uneven coverage of startups and diversified businesses.

Search still prioritizes exact and saved matches. The directory supplies suggestions in the company picker and the Openings list editor. Six existing board names (Ashby, Linear, PostHog, Ramp, Replit and Supabase) remain available outside the ranking, for 1,006 distinct suggestions before personal entries. The build bundles only display names and aliases from this file. It creates no saved records, board connections or network requests. Selecting a saved match uses its existing ID. Users can still explicitly enter their own spelling.

## Review decisions by sponsor EIN

Included outside the business-code screen

```
010627671 061528493 132951153 133417984 133924155 200375811 202632791 204898921
222575929 260331862 262188108 263912448 264175727 272793871 320517957 363310735
363556041 371490331 453135639 455293997 460723335 462852392 464364776 471645716
473100039 611648780 750289970 770034661 770307520 770430924 800555431 812580113
820544687 831960637 861696045 911996083 912197729 942819853 953630868
```

Omitted within the screen above or at the cutoff

```
030231253 043520800 043695739 060896418 061486807 130452880 133249610 134101226
204531180 208996388 231707341 260416596 262417221 262602465 262913233 264672251
272209310 300177111 311472366 382674223 411381008 431581814 450507404 461623533
481260584 521464254 522003416 522278213 541603527 561768228 581767730 582492543
592124491 593455070 650790985 651122695 760242109 811459652 813191723 814019017
815443326 825270890 831825597 841698665 841871047 843610328 843727412 860223222
863894808 874419557 900942340 911725015 954740339 992892946
```
