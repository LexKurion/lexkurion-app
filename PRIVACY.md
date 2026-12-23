# Privacy policy

Last updated: 22 December 2026

This policy covers the LexKurion GitHub App, run by LexKurion Tecnologia Ltda.

## What the App reads

When a pull request opens or changes, GitHub sends the App an event about it. The event includes the repository's name, the pull request's title and text, and the GitHub usernames involved. The App then reads:

- the list of changed files;
- the changed files that one of its tools checks;
- a few related files: the earlier version of a changed file, `.github/lexkurion.json` and `tracegate.config.json`.

## What the App does with it

It checks the files in memory and sends the results to GitHub as checks on the pull request. Anyone who can see the pull request can see them.

The App has no database. It does not store your files, sell your data, show ads, or send your code to an AI model.

## Logs

The App runs on Cloudflare Workers. When a review fails, it logs the repository's name, the commit's identifier and a general error message. When someone installs or cancels through GitHub Marketplace, it logs that this happened, without the name. It does not log the contents of files. Cloudflare also records technical details of each request, and deletes these logs after 7 days at most.

## Who else handles the data

- **GitHub** sends the events and shows the results.
- **Cloudflare** runs the App.

## Your choices

Uninstall the App in your GitHub settings at any time. It then loses access to your repositories.

## Contact

contact@lexkurion.com
