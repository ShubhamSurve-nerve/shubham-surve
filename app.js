const bodyParserErrorHandler = require('express-body-parser-error-handler')
const { urlencoded, json } = require('body-parser')
const express = require('express');
const morgan = require('morgan');
const compression = require('compression');
const router = require('./routes/stock-route');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const cookieParser = require("cookie-parser");
const sessions = require('express-session');
var { randomBytes } = require('crypto');
const cluster = require('cluster');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const errLogFolder = process.env.ERR_LOG_FOLDER;
dotenv.config({ path: './config.env'});
const port = process.env.PORT || 3000;


// Load the asset manifest and cache it in memory
const assetManifestPath = path.join(__dirname, 'dist', 'asset-manifest.json');
let assetManifest = {};
let assetManifestMtime = 0;

// Load the asset manifest from the file system and cache it in memory
function loadAssetManifest() {
    try {
        if (!fs.existsSync(assetManifestPath)) {
            assetManifest = {};
            assetManifestMtime = 0;
            return assetManifest;
        }

        const stats = fs.statSync(assetManifestPath);
        const currentMtime = stats.mtimeMs;

        if (assetManifestMtime !== currentMtime) {
            assetManifest = JSON.parse(fs.readFileSync(assetManifestPath, 'utf8'));
            assetManifestMtime = currentMtime;
        }
    } catch (err) {
        assetManifest = {};
        assetManifestMtime = 0;
    }

    return assetManifest;
}

// Resolve the asset path based on the environment and the asset manifest
function resolveAssetPath(filePath, cdnBase = process.env.CDN, env = process.env.ENV) {
    const normalizedPath = filePath.startsWith('/') ? filePath : `/${filePath}`;

    if (env == 'dev') {
        return normalizedPath;
    }

    const manifest = loadAssetManifest();
    const mappedPath = manifest[normalizedPath] || normalizedPath;
    const safeCdnBase = (cdnBase || '').replace(/\/$/, '');
    return `${safeCdnBase}${mappedPath}`;
}

let is_running = false;
if(process.env.ENV == 'prod'){
    exec(`netstat -ano | findstr :${port}`, {'shell':'powershell.exe'}, (error, stdout, stderr)=> {
        // do whatever with stdout
        if(stdout != ''|| stdout != null){
            // port is busy
            is_running = true;
        }else{
            // console.log(stdout);
            is_running = false;
    
        }
    });
}

// Check the number of available CPU.
// const totalCPUs = require('os').cpus().length;
const totalCPUs = 2;


const app = express();


/*
// i have added this for testing purpose only. will remove it
// This middleware adds a custom header to the response for worker diagnostics in development mode. because it helps identify which worker handled the request.
app.use((req, res, next) => {
    // if (process.env.WORKER_DIAGNOSTICS === 'true' && cluster.isWorker) {
        res.setHeader(
            'X-Cluster-Worker',
            process.env.WORKER_NAME || `worker-${cluster.worker?.id || process.pid}`
        );
    // }
    next();
});
*/
app.use(express.json());
app.use(cookieParser());
app.set('trust proxy', 1);
app.locals.assetPath = resolveAssetPath;
app.get('/ip', (request, response) => response.send(request.ip))

const limiter = rateLimit({
    windowMs: 1000,
    max: 1000,
    message: 'You have exceeded the 1000 requests in 1 second limit!', 
    standardHeaders: true,
    legacyHeaders: false,
});

app.disable('x-powered-by');
app.set('view engine', 'ejs');

let corsOrigin;

if (process.env.ENV == 'dev') {
    corsOrigin = ['http://127.0.0.1:3000', 'http://localhost:3000'];
} else {
    // corsOrigin = 'onetouch.kotaksecurities.com';
    corsOrigin = process.env.CORS_ORIGIN;
}
app.use(cors({
    origin: corsOrigin
}));

// VAPT changes commenting as told by ankit sir 

// app.use(function (req, res, next) {
//     res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTION");
//     res.set("X-XSS-Protection", "1;mode=block");
//     res.set("X-Content-Type-Options", "nosniff");
//     res.set("Strict-Transport-Security", "max-age=15768000; includeSubDomains");
//     res.set("Content-Security-Policy", "script-src 'self' 'unsafe-inline' gateway.kotaksecurities.com preferred.kotaksecurities.com ; object-src 'none'; style-src-elem 'self' 'unsafe-inline' fonts.googleapis.com ajax.googleapis.com cdn.jsdelivr.net code.jquery.com www.jqueryscript.net jquery.app gateway.kotaksecurities.com; script-src-elem 'self' 'unsafe-inline' ajax.googleapis.com cdn.jsdelivr.net code.jquery.com gateway.kotaksecurities.com preferred.kotaksecurities.com; font-src 'self' *.gstatic.com; connect-src 'self' wss: *.kotaksecurities.com");
//     res.set("X-Frame-Options", "SAMEORIGIN");
//     res.set("Cache-Control", "no-cache,no-store,no-cache,max-age=0");
//     next();
// })

app.use(helmet.hidePoweredBy());
app.use(helmet.frameguard());

// creating 24 hours from milliseconds
const oneDay = 1000 * 60 * 60 * 24;

//session middleware
app.use(sessions({
    secret: "4A512R651T296G579V784S",
    saveUninitialized:true,
    cookie: { sameSite: 'strict', maxAge: oneDay, secure: true },
    resave: false
}));


app.use(compression({
    level: 6,
    filter: (req, res) => {
        if (req.headers['x-no-compression']) {
            return false;
        }
        return compression.filter(req, res);
    }
}));

// VAPT changes commenting as told by ankit sir 

// body parser initilization
// app.use(urlencoded({extended: false, limit: '500kb'}));
// app.use('/', json({limit: '500kb'}));

// body parser error handler
app.use(bodyParserErrorHandler({
    errorMessage: (err) => {
        return `Invalid Request: ${err.message}`
    }    
}));

function errLog(msg){
    let d = new Date();
    let date = d.getDate();
    let mon = d.getMonth()+1;
    let year = d.getFullYear();
    let logFiledate = `${date}-${mon}-${year}`;
    let logFilename = `${errLogFolder}LOG_${logFiledate}.txt`;

    let options = {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        fractionalSecondDigits: 3
    }

    if(fs.existsSync(logFilename)){
        fs.appendFile(logFilename, new Date().toLocaleString("en-IN",options) +" : "+ msg + "\r\n", (err) => {
            if (err) throw err;
        });
    }
    else{
        fs.createWriteStream(logFilename, {
            'flags'   : 'w',
            'encoding': 'utf8',
            'mode'    : '0666',
        });
        fs.appendFile(logFilename, new Date().toLocaleString("en-IN",options) +" : "+ msg + "\r\n", (err) => {
            if (err) throw err;
        });
    }
    
}

// app.use(morgan('dev'));


// nTangle - Generate cryptographic nonce per request for CSP; must run BEFORE routes so res.locals.cspNonce is available in EJS
app.use(function (req, res, next) {
    const nonce = randomBytes(16).toString('base64');
    res.locals.cspNonce = nonce;

    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTION");
    res.set("X-XSS-Protection", "1;mode=block");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Strict-Transport-Security", "max-age=15768000; includeSubDomains");
    res.set("Content-Security-Policy",
        `script-src 'self' 'nonce-${nonce}' blob: gateway.kotaksecurities.com preferred.kotaksecurities.com; ` +
        `script-src-elem 'self' 'nonce-${nonce}' ajax.googleapis.com cdn.jsdelivr.net code.jquery.com gateway.kotaksecurities.com preferred.kotaksecurities.com lapi.kotaksecurities.com *.cloudfront.net *.clevertap-prod.com cdn.mxpnl.com cdnjs.cloudflare.com; ` +
        `script-src-attr 'unsafe-inline'; ` +
        `object-src 'none'; ` +
        `style-src-elem 'self' 'nonce-${nonce}' fonts.googleapis.com ajax.googleapis.com cdn.jsdelivr.net code.jquery.com www.jqueryscript.net jquery.app gateway.kotaksecurities.com; ` +
        `font-src 'self' *.gstatic.com; ` +
        `connect-src 'self' wss: *.kotaksecurities.com api-in.mixpanel.com`
    );
    res.set("X-Frame-Options", "SAMEORIGIN");
     if (!req.path.startsWith('/dist/')) {
        res.set("Cache-Control", "no-cache,no-store,no-cache,max-age=0");
    }
    next();
});

// caching for prod [parth]
if(process.env.ENV == 'prod'){
    app.use('/dist', express.static('dist',{maxAge : 2592000000 }));
    app.use('/', express.static('public',{maxAge : 2592000000}));
    app.use('/alert/', express.static('public',{maxAge : 2592000000}));
    app.use('/insta/', express.static('public',{maxAge : 2592000000}));
    app.use('/strategybot/', express.static('public',{maxAge : 2592000000}));
}
else{
    app.use('/', express.static('public'));
    app.use('/alert/', express.static('public'));
    app.use('/insta/', express.static('public'));
    app.use('/strategybot/', express.static('public'));
    
    app.use('/', limiter, router);
}

// Error handling middleware to prevent html error response 
app.use(function (err, req, res, next) {
    res.status(500).json({
        error: "Error occurred while parsing data", 
    })
    errLog(req.path+': '+err.message);
    next();
})

// clustering for prod [parth]
if(process.env.ENV == 'prod'){
    let workerPID = [];
    let workerSequence = 0;

    const forkWorker = () => {
        workerSequence += 1;
        const workerName = `worker-${workerSequence}`;
        return cluster.fork({ WORKER_NAME: workerName });
    };

    // // For Master process
    if (cluster.isMaster) {
        console.log(`Number of CPUs is ${totalCPUs}`);
        console.log(`Master ${process.pid} is running`);
    
        // Fork workers.
        for (let i = 0; i < totalCPUs; i++) {
        forkWorker();
        }
    
        cluster.on("exit", (worker, code, signal) => {
        const exitedWorkerName = worker.process.env.WORKER_NAME || `worker-${worker.id}`;
        console.log(`worker ${exitedWorkerName} (${worker.process.pid}) died`);
        console.log("Let's fork another worker!");
        if(!is_running) forkWorker();
        else process.exit();
        });

    } 
    // For Worker
    else {
        const workerName = process.env.WORKER_NAME || `worker-${cluster.worker?.id || process.pid}`;
        console.log(`Worker ${workerName} (${process.pid}) started`);
        workerPID.push(process.pid);
        console.log(workerPID);
        app.use('/', limiter, router);

        if(is_running){
            process.exit()
        }
        else{
            var server = app.listen(port, () => {
                console.log(`[SERVER_UP] Listening on port ${port}`);
                errLog(`[SERVER_UP] Listening on port ${port}`);
            });
            
            console.log("BEFORE:" , server.keepAliveTimeout);
            console.log("BEFORE:" , server.headersTimeout);
            
            server.keepAliveTimeout = 61000; 
            // Ensure all inactive connections are terminated by the ALB, by setting this a few seconds higher than the ALB idle timeout
            server.headersTimeout = 61000; 
            // Ensure the headersTimeout is set higher than the keepAliveTimeout due to this nodejs regression bug: https://github.com/nodejs/node/issues/27363
            
            console.log("AFTER:" , server.keepAliveTimeout);
            console.log("AFTER:" , server.headersTimeout);
        }
        
    }
}
module.exports = app;