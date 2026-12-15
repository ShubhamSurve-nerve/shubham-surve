const express = require('express');
const app = require('./app');
const dotenv = require('dotenv');

dotenv.config({ path: './config.env'});

const port = process.env.PORT || 3000;

if(process.env.ENV == 'dev'){
    // shifted to app.js
    var server = app.listen(port, () => {
      console.log(`[SERVER_UP] Listening on port ${port}`);
    });
    
    console.log("BEFORE:" , server.keepAliveTimeout);
    console.log("BEFORE:" , server.headersTimeout);
    
    server.keepAliveTimeout = 61000; 
    // Ensure all inactive connections are terminated by the ALB, by setting this a few seconds higher than the ALB idle timeout
    server.headersTimeout = 61000; 
    // Ensure the headersTimeout is set higher than the keepAliveTimeout due to this nodejs regression bug: https://github.com/nodejs/node/issues/27363
    
    console.log("AFTER:" , server.keepAliveTimeout);
    console.log("AFTER:" , server.headersTimeout);;
}