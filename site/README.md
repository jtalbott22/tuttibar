# tuttibar.com

One page, three.js, no framework. The model on screen is the real part file.

```
npm install
npm run dev      # local preview
npm run build    # writes dist/
```

`deploy.ps1` publishes `dist/` to S3 and refreshes CloudFront. It shows what it will do before changing anything.
