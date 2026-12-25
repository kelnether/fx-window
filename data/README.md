# Reference data

Source: ECB statistics.

- [Euro foreign exchange reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)
- [ECB time series archive](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip)
- [ESCB statistics reuse policy](https://www.ecb.europa.eu/stats/ecb_statistics/governance_and_quality_framework/html/usage_policy.en.html)

The bundled snapshot contains 7,165 dates from 4 January 1999 through 24 December 2026. The original table quotes currency units per EUR. The publication calendar and the first available date differ across series.

The value of `globalThis.ECB_CSV` in `ecb.js` is the unmodified text of `eurofxref-hist.csv` from the official archive, including inactive columns and missing values. The JavaScript wrapper allows a browser to read it locally without a server. Historical rows, calculated cross rates, inverse rates, simulations and exports should be distinguished from each other. All calculations and the README illustration are independent work by this project. The ECB does not endorse them.

To update the snapshot using the Python standard library, see the [development instructions](../README.md#development). The script checks the archive shape, active codes, rates and date ordering before atomically replacing the packaged file. Update the snapshot dates here and in the main README when refreshing.
