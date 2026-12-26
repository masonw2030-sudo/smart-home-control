def samsung_fixture():
    """Protocol fixtures are only imported by tests, never bundled with the app."""
    def device(uid,label,features,parent=None):
        caps=[dict(id=k,status={attr:dict(value=v) for attr,v in status.items()}) for k,status in features.items()]
        return dict(deviceId=uid,label=label,components=[dict(id='main',capabilities=caps)],
                    parentDeviceId=parent,health={"state":"ONLINE"})
    return {"items":[
        device('tv','Living room TV',{'switch':{'switch':'on'},'tvChannel':{'tvChannel':12},
                'audioVolume':{'volume':23},'audioMute':{'mute':'unmuted'}}),
        device('desk','Reading lamp',{'switch':{'switch':'on'},'switchLevel':{'level':58}},'tv'),
        device('wash','Washing machine',{'washerOperatingState':{'machineState':'run','washerJobState':'rinse',
               'supportedMachineStates':['pause','stop'],'completionTime':'2026-12-26T07:30:00Z'}}),
        device('bake','Oven',{'ovenOperatingState':{'machineState':'run','ovenJobState':'cooking'},
               'temperatureMeasurement':{'temperature':180},'switch':{'switch':'on'}}),
        device('clean','Dishwasher',{'dishwasherOperatingState':{'machineState':'stop','dishwasherJobState':'finish'}}),
        device('dry','Dryer',{'dryerOperatingState':{'machineState':'pause','dryerJobState':'drying'}}),
        device('audio','Kitchen speaker',{'audioVolume':{'volume':27},'mediaPlayback':{'playbackStatus':'paused',
                'supportedPlaybackCommands':['play','pause']}}),
        device('cold','Fridge',{'contactSensor':{'contact':'closed'}})]}

