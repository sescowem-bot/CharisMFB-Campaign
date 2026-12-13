const headers=[{key:'X-Content-Type-Options',value:'nosniff'},{key:'X-Frame-Options',value:'DENY'},{key:'Referrer-Policy',value:'no-referrer'},{key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'}];
if(process.env.NODE_ENV==='production')headers.push({key:'Strict-Transport-Security',value:'max-age=31536000'});

// These files are repository/build-time material, not runtime dependencies.
// Keep the Linux x64 glibc Sharp binaries because two API routes use Sharp.
const traceExcludes=[
 './MD/**/*',
 './docs/**/*',
 './tests/**/*',
 './supabase/**/*',
 './scripts/**/*',
 './.github/**/*',
 './node_modules/grapesjs/**/*',
 './node_modules/read-excel-file/**/*',
 './node_modules/@img/sharp-darwin-*/**/*',
 './node_modules/@img/sharp-freebsd-*/**/*',
 './node_modules/@img/sharp-linux-arm*/**/*',
 './node_modules/@img/sharp-linux-ppc64/**/*',
 './node_modules/@img/sharp-linux-riscv64/**/*',
 './node_modules/@img/sharp-linux-s390x/**/*',
 './node_modules/@img/sharp-linuxmusl-*/**/*',
 './node_modules/@img/sharp-wasm32/**/*',
 './node_modules/@img/sharp-webcontainers-wasm32/**/*',
 './node_modules/@img/sharp-win32-*/**/*',
 './node_modules/@img/sharp-libvips-darwin-*/**/*',
 './node_modules/@img/sharp-libvips-linux-arm*/**/*',
 './node_modules/@img/sharp-libvips-linux-ppc64/**/*',
 './node_modules/@img/sharp-libvips-linux-riscv64/**/*',
 './node_modules/@img/sharp-libvips-linux-s390x/**/*',
 './node_modules/@img/sharp-libvips-linuxmusl-*/**/*'
];

const config={
 poweredByHeader:false,
 experimental:{serverActions:{bodySizeLimit:'3mb'}},
 outputFileTracingExcludes:{
  '/*':traceExcludes,
  'next-server':traceExcludes
 },
 async headers(){return [{source:'/:path*',headers}];}
};
export default config;
