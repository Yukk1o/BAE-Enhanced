// Run via AfterFX -m -r with the isolated frames.aex fixture and an empty BAE_FRAME_TEST folder.
(function () {
    var root = $.getenv('BAE_FRAME_TEST');
    if (!root || !new Folder(root).exists || (app.project && (app.project.file || app.project.numItems))) return;
    root += '/';
    var aep = new File(root+'Particle.aep');
    if (aep.exists || new File(root+'jsx.txt').exists) return;
    var command = app.findMenuCommandId('BAE Frame Check');
    var tasks = ['fill','changed','base','high','restore','keyed','reopened','solo','direct'];
    var stages = ['source','after','before','last','all'];
    var c, l, step = 0, waiting = false, since, current, particle;
    function log(text) {
        var f = new File(root+'jsx.txt'); f.encoding='UTF-8';
        if (f.open('a')) { f.writeln(text); f.close(); }
    }
    function check(b,s) { if (!b) throw new Error(s); }
    function own() { return app.project && app.project.file && app.project.file.fsName == aep.fsName; }
    function finish() {
        if (!own()) return;
        var endFile = new File(root+'End.aep');
        app.project.save(endFile);
        app.endSuppressDialogs(false);
        $.global.baeFrameExit=function(){
            if(app.project && app.project.file && app.project.file.fsName==endFile.fsName && !app.project.dirty) app.quit();
        };
        app.scheduleTask('$.global.baeFrameExit()',1000,false);
    }
    function effects(layer) {return layer.property('ADBE Effect Parade');}
    function create(isParticle) {
        c = app.project.items.addComp(isParticle?'Particle':'Fill',640,360,1,3,24);
        c.layers.addSolid([0,0,0],'Black',640,360,1,3);
        l = c.layers.addSolid(isParticle?[0,0,0]:[0.2,0.4,0.6],'BAE-QA-test',640,360,1,3);
        var fx = effects(l), type = isParticle?'tc Particular':'ADBE Fill';
        check(fx.canAddProperty(type),'missing '+type);
        fx.addProperty(type); fx.addProperty('ADBE Invert');
        if (!isParticle) fx.property(1).property('ADBE Fill-0002').setValue([1,0,0,1]);
        log(type+' params='+fx.property(1).numProperties);
    }
    function rate() {
        var p=effects(l).property(1).property('tc Particular-0146');
        check(p && p.matchName=='tc Particular-0146' && p.canVaryOverTime && !p.expression,'bad rate');
        return p;
    }
    function reference(task) {
        // Independent host renders use a duplicate with a physically truncated stack.
        var ref=c.duplicate(), chain=effects(ref.layer(1));
        var time=task=='direct'?37/24:1;
        ref.openInViewer();ref.time=time;
        var count=chain.numProperties;
        for(var i=count;i>=(task=='direct'?1:0);--i) {
            if(i<count) chain.property(i+1).remove();
            ref.saveFrameToPng(time,new File(root+task+'-ref'+i+'.png'));
            $.sleep(550);
        }
        ref.remove();
    }
    function invoke(task) {
        if(task=='fill') create(false);
        if(task=='changed') effects(l).property(1).property('ADBE Fill-0002').setValue([0,1,0,1]);
        if(task=='base') create(true);
        if(task=='keyed') {
            var p=rate();
            for(var i=0;i<3;++i){p.setValueAtTime(i,[100,600,100][i]);p.setInterpolationTypeAtKey(i+1,KeyframeInterpolationType.LINEAR,KeyframeInterpolationType.LINEAR);}
        }
        if(task=='reopened') {
            app.project.save();app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);app.open(aep);
            check(own(),'unexpected project');c=null;
            for(var j=1;j<=app.project.numItems;++j){var item=app.project.item(j);if(item instanceof CompItem && item.name=='Particle')c=item;}
            l=c.layer(1);
        }
        if(task=='solo') {
            effects(l).property(2).remove();
            check(effects(l).numProperties==1,'expected only Particular');
            stages=['source','after','all'];
        }
        if(task=='direct') stages=['after'];
        c.openInViewer(); c.time=1; l.name='BAE-QA-'+task;
        for(var k=1;k<=c.numLayers;++k)c.layer(k).selected=(k==1);
        effects(l).property(1).selected=true;
        particle=step>=2;
        if(particle)log(task+' input '+rate().name+' '+rate().value+' index='+rate().propertyIndex);
        log('request '+task);app.executeCommand(command);
        since=new Date().getTime(); waiting=true;
    }
    $.global.baeFrameCheck=function(){
        try {
            check(own(),'unrelated project');
            if(!waiting){
                if(step==tasks.length){log('DONE');finish();return;}
                current=tasks[step];invoke(current);
            }else{
                var ok=true;
                for(var i=0;i<stages.length;++i)if(!new File(root+current+'-'+stages[i]+'.rgba').exists)ok=false;
                check(new Date().getTime()-since<45000,'timeout '+current);
                if(ok){
                    if(particle){
                        var property=rate(), vals=[];
                        for(var j=0;j<3;++j)vals.push(property.valueAtTime(j,false));
                        log(current+' read '+vals.join(','));
                        var animated=current=='keyed'||current=='reopened'||current=='solo'||current=='direct';
                        check(property.numKeys==(animated?3:0),'wrong key count '+property.numKeys);
                        for(var k=0;k<3;++k){
                            var expected=(current=='high'||(animated && k==1))?600:100;
                            check(Math.abs(vals[k]-expected)<0.0001,current+' at '+k+' expected '+expected+' got '+vals[k]);
                        }
                    }
                    reference(current);log('PASS '+current);++step;waiting=false;
                }
            }
            app.scheduleTask('$.global.baeFrameCheck()',250,false);
        }catch(e){log('FAIL '+e.message+' line '+e.line);finish();}
    };
    app.exitAfterLaunchAndEval=false;
    app.beginSuppressDialogs();
    if(!app.project)app.newProject();
    app.project.bitsPerChannel=8;app.project.save(aep);
    log('AE '+app.version+' command='+command);
    if(!command){log('FAIL missing command');finish();return;}
    // Let host start-up and the initial project load finish before asking for frames.
    app.scheduleTask('$.global.baeFrameCheck()',12000,false);
}());
