import Foundation
import AppKit

struct Local: Decodable { let code:String }
struct Status: Decodable { let ok:Bool; let at:Double; let detail:String }
let folder=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/AtlanteSync")
func read<T:Decodable>(_ name:String, as type:T.Type) -> T? {
    guard let data=try? Data(contentsOf:folder.appendingPathComponent(name)) else { return nil }
    return try? JSONDecoder().decode(type,from:data)
}
func loadCode()->String? {
    guard let cfg=read("config.json",as:Local.self),cfg.code.range(of:"^[0-9a-f]{32}$",options:.regularExpression) != nil else {return nil}
    return cfg.code
}
func run() {
    guard let code=loadCode() else{
        let error=NSAlert()
        error.messageText="Questo Mac non è configurato"
        error.informativeText="Apri Collega iPhone sul Mac dove è stato configurato il servizio Atlante."
        error.runModal()
        return
    }
    let report=read("status.json",as:Status.self)
    let fresh=Date().timeIntervalSince1970-(report?.at ?? 0)/1000 < 120
    let state=fresh ? report?.detail ?? "Inizializzazione" : "Servizio inattivo. Apri Atlante sul Mac."
    let alert=NSAlert()
    alert.messageText="Collega iPhone ad Atlante"
    alert.informativeText="Mac · "+state+"\n\n1. Inquadra il QR e apri Atlante in Safari. Controlla che l’indirizzo sia atlante-investimenti.michele-gallo33.workers.dev.\n\n2. Tocca Condividi e Aggiungi alla schermata Home. Apri Atlante dalla nuova icona.\n\n3. Tocca Collega il tuo Mac e incolla il codice. Se non hai gli appunti condivisi, mostralo qui e trascrivilo. Non inviarlo ad altre persone."
    if let url=Bundle.main.url(forResource:"Atlante",withExtension:"png"),let img=NSImage(contentsOf:url){alert.icon=img}
    let view=NSView(frame:NSRect(x:0,y:0,width:336,height:194))
    if let url=Bundle.main.url(forResource:"apri",withExtension:"png"){
        let qr=NSImageView(frame:NSRect(x:72,y:1,width:192,height:192))
        qr.image=NSImage(contentsOf:url)
        qr.imageScaling = .scaleProportionallyUpOrDown
        view.addSubview(qr)
    }
    alert.accessoryView=view
    alert.addButton(withTitle:"Copia codice")
    alert.addButton(withTitle:"Mostra codice")
    alert.addButton(withTitle:"Chiudi")
    let result=alert.runModal()
    if result == .alertFirstButtonReturn{
        let pb=NSPasteboard.general
        pb.clearContents()
        pb.setString(code,forType:.string)
        let done=NSAlert()
        done.messageText="Codice copiato"
        done.informativeText="Incollalo in Atlante sull’iPhone. Sostituiscilo negli appunti copiando un altro testo dopo aver concluso."
        done.runModal()
    }else if result == .alertSecondButtonReturn {
        let detail=NSAlert()
        detail.messageText="Codice di abbinamento riservato"
        detail.informativeText="Inserisci gli otto gruppi in ordine. Sono ammessi spazi e trattini."
        let parts=stride(from:0,to:32,by:4).map{String(code.dropFirst($0).prefix(4))}
        let field=NSTextField(labelWithString:parts.prefix(4).joined(separator:" ")+"\n"+parts.suffix(4).joined(separator:" "))
        field.font=NSFont.monospacedSystemFont(ofSize:21,weight:.medium)
        field.frame=NSRect(x:0,y:0,width:305,height:64)
        field.isSelectable=true
        detail.accessoryView=field
        detail.addButton(withTitle:"Chiudi")
        detail.runModal()
    }
}
if CommandLine.arguments.last=="--check" {
    let ok=loadCode() != nil && Bundle.main.url(forResource:"apri",withExtension:"png") != nil
    print(ok ? "Pairing resources ready" : "Missing local resources")
    exit(ok ? 0:1)
}
let app=NSApplication.shared
app.setActivationPolicy(.accessory)
app.activate(ignoringOtherApps:true)
run()
