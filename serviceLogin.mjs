
import {sack} from "sack.vfs";
const JSOX = sack.JSOX;
import {Events} from "sack.vfs/Events";

const AsyncFunction = Object.getPrototypeOf( async function() {} ).constructor;

//open( { protocol: "userDatabaseClient"
//      , server : "ws://localhost:8089/"
//    } );

const l = {
	sockets : [],
	connected : false,
};

let Import = null;

const towers = process.env.LOGIN_TOWERS?JSOX.parse( process.env.LOGIN_TOWERS ):["wss://app.d3x0r.org:8399","wss://d3x0r.org:31337/","wss://www.d3x0r.org:31337/","ws://sp.d3x0r.org:31337/" /*,"wss://d3x0r-user-database.herokuapp.com/"*/];

//console.log( "Service Login started..." );
/*
// this is what the client will end up implementing... 
//  msg will be op:expect, addr, name, ...
function expectUser( ws, msg ){
	const id = sack.Id();
	l.expect.set( id, msg );
	ws.send( JSOX.stringify( {op:"expect", rid:msg.id, id:id, addr:config.publicAddress } ) );
}
*/

let waitFail = null;
let waitOk = null;
export let wait = new Promise( (res,rej)=>{
	waitOk = res; waitFail = rej;
});
export let wsc = null;

class Socket extends Events{
	ws = null;
	#towers = [];
	#url = null;
	#protocol = null;
	#opts = null;
	processMessage = null; // default message handler
	static #tower = 0;
	#tower_ = 0;
	constructor( url,protocol,opts ) {
		super();
		this.#url = url;
		this.#protocol = protocol;
		this.#opts = opts;
		this.#towers = opts.towers||towers;
		//l.sockets.push( this );
		this.#tower_ = Socket.#tower++;
		while( !towers[Socket.#tower] && Socket.#tower < towers.length ) Socket.#tower++;
		if( Socket.#tower === towers.length ) Socket.#tower = 0;

		//console.log( "Constructing new socket..." );
		this.open();
		//console.log( "this opened?" );
	}
	get tower() {
		return this.#tower;
	}
	static get tower() {
		return Socket.#tower;
	}
	set onmessage(f) { this.on("message",f ) }
	set onclose(f) { this.on("close",f ) }
	set onerror(f) { this.on("error",f ) }
	set onopen(f) { this.on("open",f ) }
	open() {
		// try multiple hosts... 
		const self = this;
		//console.trace( "Connecting to URL (from tower?):", this.#url, towers[this.#tower_] );
		//console.log( "calling sack open client..", towers );
		if( DbRemote.connected.length ) {
			console.log( "Already connected; don't try to open another server...");
			return;
		}
		if( this.ws ) {
			console.trace( "At least wait until it closes..." );
			return;
		}
		//console.trace( "Socket (re)open" );
		if( !this.#url ) {
			//let tries = 0
			if( self.#tower_ < towers.length ) {
				console.log( "Trying:", towers, towers[self.#tower_], this.#protocol );
				this.ws = sack.WebSocket.Client( towers[self.#tower_], this.#protocol, this.#opts );
			} else {
				console.error( "!!! No towers were configured" );
				return;
			}
		} else      {
			console.log( "opening with a single URL:", this.#url );
			this.ws = sack.WebSocket.Client( this.#url, this.#protocol, this.#opts );
		}
		let notOpened = false;
		this.ws.on('open', function(  ) {
			const ws = this;
			self.on( "open", this );

			const idx = l.sockets.findIndex( sock=>sock===self );
			//console.log( "my own socket in sockets: (shouldn't have this?)", idx );
			if( idx >= 0 ) l.sockets.splice( idx, 1 );
			//console.log( "Closing all other open sockets...", l.sockets.length);
			l.sockets.forEach( sock=>sock.close( 3000, "Nevermind" ) );
			l.sockets.length = 0;
			l.sockets.push( self );
			l.connected = self;
			DbRemote.connected.push( self );
			console.log( "websocket open. (shouldn't be a close?)", towers[self.#tower_] );
		} );
		this.ws.on('close', function( a,b) {
			if( !notOpened ) {
				const idx = l.sockets.findIndex( sock=>sock===self );
				if( idx >= 0 ) l.sockets.splice( idx, 1 );
				self.on( "close",a,b );
				if( l.connected === self ) l.connected = null;
				// if this didn't connect?
				console.log( "websocket closed.",towers[self.#tower_], a,b );
			} else {
				console.log( "not sending self close - so no timeout set?" );
			}
		} );
		this.ws.on('error', function(a,b) {
			notOpened = true;
			self.on( "error", a,b );
			//console.log( "websocket error." );
		} );
		this.ws.on('message', function( msg ) {
			self.on( "message", msg );
		} );
	}

	send(m) {
		try {
		if( "string" === typeof( m ) )
			this.ws.send(m);
		else
			this.ws.send(JSOX.stringify( m ) );
		}catch( err ) {
			console.log( "Send to closed socket:", err, m );
		}
	}
	close(code,reason ) {
		this.ws.close(code,reason);
	}
}

/**
* returns a promise that eventualy resolves into a connected client socket
*/
async function open( opts ) {
	const protocol = opts?.protocol || "protocol";

	let resolveOne;
	return new Promise( (res,rej)=>{
		resolveOne = res;
		//do {
			// try several at once actually...
			 tryOne(  );
		//} while( Socket.tower );
	});

	// the call to Socket() steps through the towers to onnect to....
	function tryOne( n ) {
		const tid = DbRemote.timeout.findIndex( to=>to.id === n );
		if( tid >= 0 ) DbRemote.timeout.splice( tid, 1 );
		//console.log( "connect protocol:", protocol );

		const client = new Socket( null, protocol, { perMessageDeflate: false } );
		//console.log( "there's a new socket for each one...");
		DbRemote.connecting.push(client);
		//var client = sack.WebSocket.Client( server, protocol, { perMessageDeflate: false } );
		client.on("open", function (ws)  {
			//const ws = this;
			timeoutValue = 5000;
			console.log( "Clearing other sockets in timeout from trying more...", DbRemote.timeout.length );
			DbRemote.timeout.forEach( timer=>clearTimeout( timer.timer ));
			DbRemote.timeout.length = 0;

			const wsid = DbRemote.connecting.findIndex( (c)=>c===client );
			if( wsid >= 0)
				DbRemote.connecting.splice(wsid,1 );

			if( resolveOne ) {
				resolveOne( client );
				resolveOne = null;
			}
			console.log( "Connected (service identification in process; consult config .jsox files)" );
			//console.log( "ws: ", this ); //  ws is also this
			ws.onmessage = ( msg_ )=> {
				const msg = sack.JSOX.parse( msg_ );
				if( msg.op === "addMethod" ) {
					try {
						var f = new AsyncFunction( "Import", "on", "opts", "socket", msg.code );
						const p = f.call( ws, (m)=>(Import?Import(m):import(m)), UserDbRemote.on.bind(UserDbRemote), opts, client );
						p.then( ()=>{
							client.on( "connect", ws );
						} );
						//console.log( "Added methods to socket" )
					} catch( err ) {
						console.log( "Function compilation error:", err,"\n", msg.code );
					}
				}
				else {
					if( client.processMessage && !client.processMessage( msg )  ){
						if( msg.op === "authorize" ) {
							// expect a connection from a user.
							client.on( "authorize", msg.user );
						}
						else {
							console.log( "unknown message Received:", msg );
						}
					}
				}
    		};
		} );

		let timeoutValue = 5000;
		client.on( "close", function( code,reason ) {
			// both lists hold the Socket wrapper (`client`), not the raw websocket; comparing
			// against the websocket never matched, so a closed connection stayed "connected"
			// and the retry below refused to open ("Already connected...") - a service never
			// came back after the login server restarted.
			const wsid = DbRemote.connecting.findIndex( (c)=>c===client );
			if( wsid >= 0)
				DbRemote.connecting.splice(wsid,1 )
			const wsid2 = DbRemote.connected.findIndex( (c)=>c===client );
			if( wsid2 >= 0)
				DbRemote.connected.splice(wsid2,1 )
	

			//console.log( "(maybe we don't do this? unopened connection closed, but added timer)", !l.connected , ( l.connected === client ) );
			if( !l.connected || ( l.connected === client ) ) {
				timeoutValue = timeoutValue * 1.5;
				const timer = { id:DbRemote.timeouts++, timer:0 };
				timer.timer = setTimeout( ()=>tryOne(timer.id), timeoutValue );
				DbRemote.timeout.push( timer );
			} 
			//else 
			//	console.log( "something else is connected I guess?", !!l.connected );
		} );


		return client;
	}
	

} 

// the connected login-server socket, once the server has given it its methods
function dataSocket() {
	const socket = l.connected;
	return ( socket && "function" === typeof socket.getData ) ? socket : null;
}

export class DbRemote extends Events {
	static connecting = [];
	static timeouts = 0;
	static timeout = [];
	static connected = [];
	static open(opts) {
		const realOpts = Object.assign( {server:towers}, opts );
		realOpts.protocol= "userDatabaseClient";
		realOpts.authorize = (a)=>{
			console.log( "authorize argument:", a );
		}
		//console.log( "Open with real opts? (long promise)", realOpts );
		return open(realOpts);
	}
	set import(val) {
		Import = val;
	}

	// What this service keeps against one of its users, held by the login server.
	// UID is the id the expect message named the user by.  Both resolve with
	// { ok, UID, rev, data }; ok:false carries `error` (and `conflict` for a stale `rev`).
	// A change made elsewhere arrives as the "dataChanged" event: UserDbRemote.on( "dataChanged", cb ).
	// scope picks the level: "domain" (default, shared with the domain's other services),
	// "org" (shared with every service of the organization) or "service" (this service's own).
	// The answer and the "dataChanged" event carry the same `scope`.
	static getData( UID, scope ) {
		const socket = dataSocket();
		return socket ? socket.getData( UID, scope ) : Promise.reject( new Error( "Not connected to a login server." ) );
	}
	// patch: { set:{key:value}, unset:[key], rev } or just an object of values to set
	static setData( UID, patch, scope ) {
		const socket = dataSocket();
		return socket ? socket.setData( UID, patch, scope ) : Promise.reject( new Error( "Not connected to a login server." ) );
	}
	
}

export async function requestService( domain, service, onGotService ) {
	console.log( "standard interface, requests service:", domain, service, onGotService );
}

export async function firstConnect() {
	dbRemote.open();
}

export const UserDbRemote = DbRemote;

// return
// return UserDbRemote;//"this usually isn't legal?";
